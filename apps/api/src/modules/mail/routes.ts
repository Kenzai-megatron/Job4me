import {
  mailLinkRequestSchema,
  mailLinkStartSchema,
  mailStatusSchema,
  mailTestResultSchema,
  mailUnlinkResultSchema,
} from '@job4me/contracts';
import { and, eq, recordAudit, schema, withUser } from '@job4me/db';
import { resources } from '@job4me/i18n';
import { aliasOf, GMAIL_READ_SCOPE, MailError, type OutgoingMail } from '@job4me/mail';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppDeps } from '../../context';
import { HttpError } from '../../errors';
import { refuseTestProfile, requireRecentAuth, requireSession } from '../auth/guards';
import { clock } from '../auth/clock';
import {
  accessTokenFor,
  linkingOf,
  mailOf,
  readAccount,
  refreshTokenOf,
  webClient,
} from './account';
import { finishLink, startLink } from './link';

// The mailbox on the Settings screen (phase 5 plan, section 4; ADR 0023): its link with Google,
// its disconnection and a test mail to Mehdi's own address. No application is sent from here.

const callbackQuerySchema = z.object({
  state: z.string().max(200).optional(),
  code: z.string().max(4096).optional(),
  error: z.string().max(200).optional(),
});

/** « Name <address> » or a bare address, from the configuration (development sender). */
function senderOf(value: string): OutgoingMail['from'] {
  const match = /^(.*)<([^<>]+)>\s*$/.exec(value);
  if (!match) return { address: value.trim() };
  const name = (match[1] ?? '').trim();
  return { ...(name ? { name } : {}), address: (match[2] ?? '').trim() };
}

/**
 * Limits counted per account once the session is read: behind Tailscale every request comes
 * from the same address.
 */
const perAccount = {
  hook: 'preHandler' as const,
  keyGenerator: (request: FastifyRequest) => request.session?.userId ?? request.ip,
};

export function mailRoutes(deps: AppDeps): FastifyPluginAsyncZod {
  const settings = deps.config.settings.mail.gmail;
  return async (app) => {
    app.get(
      '/api/mail-account',
      { schema: { response: { 200: mailStatusSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        const mail = mailOf(deps);
        return withUser(deps.db, userId, async (tx) => {
          const row = await readAccount(tx, userId);
          const [user] = await tx
            .select({ email: schema.users.email })
            .from(schema.users)
            .where(eq(schema.users.id, userId));
          const usable = row && !row.invalidAt ? row.address : null;
          return {
            transport: mail.transport.kind,
            linking: linkingOf(mail),
            account: row
              ? {
                  address: row.address,
                  scopes: row.scopes,
                  linkedAt: row.linkedAt.toISOString(),
                  lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
                  valid: !row.invalidAt,
                }
              : null,
            testAddress:
              mail.transport.kind === 'gmail' ? usable : (row?.address ?? user?.email ?? null),
            alerts: {
              alias: row
                ? aliasOf(row.address, deps.config.settings.mail.alerts.aliasSuffix)
                : null,
              granted: Boolean(row && !row.invalidAt && row.scopes.includes(GMAIL_READ_SCOPE)),
            },
          };
        });
      },
    );

    // Linking a mailbox lets Job4me send in Mehdi's name: a fresh identity check first.
    app.post(
      '/api/mail-account/link',
      {
        config: {
          rateLimit: { ...perAccount, max: settings.linkRequestsPerMinute, timeWindow: '1 minute' },
        },
        schema: { body: mailLinkRequestSchema, response: { 200: mailLinkStartSchema } },
      },
      async (request) => {
        const { userId } = requireRecentAuth(request, deps);
        await refuseTestProfile(deps, userId);
        if (!webClient(mailOf(deps))) throw new HttpError(409, 'mail_link_unavailable');
        const url = await startLink(deps, userId, clock(deps)(), {
          readAlerts: request.body.readAlerts,
        });
        await recordAudit(deps.db, {
          actorType: 'user',
          actorUserId: userId,
          action: 'mail.link_started',
          outcome: 'success',
          requestId: request.id,
        });
        return { url };
      },
    );

    // Google's return, without the session cookie: the single-use state stands for it. Always a
    // redirection to Settings, never an echo of what came in.
    app.get(
      '/api/mail/oauth/callback',
      {
        config: { rateLimit: { max: settings.callbackRequestsPerMinute, timeWindow: '1 minute' } },
        schema: { querystring: callbackQuerySchema },
      },
      async (request, reply) => {
        let outcome;
        try {
          outcome = await finishLink(deps, request.query, clock(deps)(), request.id);
        } catch (error) {
          request.log.error({ err: error }, 'mail link failed');
          outcome = 'failed' as const;
        }
        return reply
          .header('cache-control', 'no-store')
          .header('referrer-policy', 'no-referrer')
          .redirect(`${deps.config.settings.app.publicOrigin}/settings/mail?link=${outcome}`, 303);
      },
    );

    // Disconnecting: the token is revoked at Google, then erased here even if Google is away.
    app.delete(
      '/api/mail-account',
      { schema: { response: { 200: mailUnlinkResultSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        const row = await withUser(deps.db, userId, (tx) => readAccount(tx, userId));
        if (!row) throw new HttpError(404, 'not_found');
        const revoked = await mailOf(deps).google.revoke(refreshTokenOf(deps, row));
        await withUser(deps.db, userId, async (tx) => {
          await tx
            .delete(schema.mailAccounts)
            .where(and(eq(schema.mailAccounts.id, row.id), eq(schema.mailAccounts.userId, userId)));
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'mail.unlinked',
            outcome: 'success',
            targetType: 'mail_account',
            requestId: request.id,
            metadata: { revoked },
          });
        });
        return { revoked };
      },
    );

    // « Envoyer un test »: one mail to Mehdi's own address, by the transport of this server.
    app.post(
      '/api/mail-account/test',
      {
        config: {
          rateLimit: { ...perAccount, max: settings.testSendsPerHour, timeWindow: '1 hour' },
        },
        schema: { response: { 200: mailTestResultSchema } },
      },
      async (request) => {
        const { userId } = requireSession(request);
        await refuseTestProfile(deps, userId);
        const mail = mailOf(deps);
        const now = clock(deps)();
        const [user] = await withUser(deps.db, userId, (tx) =>
          tx
            .select({ email: schema.users.email, name: schema.users.displayName })
            .from(schema.users)
            .where(eq(schema.users.id, userId)),
        );
        if (!user) throw new HttpError(404, 'not_found');
        let to: string;
        let from: OutgoingMail['from'];
        let auth: { accessToken: string } | undefined;
        let accountId: string | null = null;
        if (mail.transport.kind === 'gmail') {
          const { row, accessToken } = await accessTokenFor(deps, userId, now);
          to = row.address;
          from = { name: user.name, address: row.address };
          auth = { accessToken };
          accountId = row.id;
        } else {
          const row = await withUser(deps.db, userId, (tx) => readAccount(tx, userId));
          to = row?.address ?? user.email;
          from = senderOf(deps.config.settings.mail.from);
          accountId = row?.id ?? null;
        }
        const texts = resources.fr.translation.mail;
        try {
          await mail.transport.send(
            { from, to, subject: texts.testSubject, text: texts.testBody },
            auth,
          );
        } catch (error) {
          request.log.warn(
            { code: error instanceof MailError ? error.code : 'unknown' },
            'test mail failed',
          );
          throw new HttpError(502, 'mail_send_failed');
        }
        await withUser(deps.db, userId, async (tx) => {
          if (accountId) {
            await tx
              .update(schema.mailAccounts)
              .set({ lastUsedAt: now })
              .where(
                and(eq(schema.mailAccounts.id, accountId), eq(schema.mailAccounts.userId, userId)),
              );
          }
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'mail.test_sent',
            outcome: 'success',
            requestId: request.id,
            metadata: { transport: mail.transport.kind },
          });
        });
        return { to, transport: mail.transport.kind };
      },
    );
  };
}

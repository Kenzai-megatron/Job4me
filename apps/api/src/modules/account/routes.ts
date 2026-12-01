import { and, asc, eq, gt, recordAudit, schema, sql, withUser } from '@job4me/db';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import type { AppDeps } from '../../context';
import { clock } from '../auth/clock';
import { HttpError } from '../../errors';
import { requireRecentAuth } from '../auth/guards';
import { exportAccount } from './export';

// « Exporter mes données » (phase 7 plan, section 6; ADR 0029): after a sign-in of less than five
// minutes, one export a minute per account; a JSON file of the account's data, never a secret.
// Neither its content nor its name is logged; the audit log notes the export, nothing of it. Only
// the exports made count: a request refused for want of a fresh check, then made again once the
// identity is confirmed, is one export. Requests themselves are limited more widely, against abuse.

const MINUTE_MS = 60_000;

/** Counted per account once the session is read: behind Tailscale every request shares an address. */
const perAccount = {
  hook: 'preHandler' as const,
  keyGenerator: (request: FastifyRequest) => request.session?.userId ?? request.ip,
};

export function accountDataRoutes(deps: AppDeps): FastifyPluginAsyncZod {
  const { settings } = deps.config;
  const now = clock(deps);
  const day = (date: Date) =>
    new Intl.DateTimeFormat('en-CA', {
      timeZone: settings.collect.schedule.timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);

  return async (app) => {
    app.post(
      '/api/account/export',
      {
        config: {
          rateLimit: {
            max: settings.account.attemptsPerMinute,
            timeWindow: '1 minute',
            ...perAccount,
          },
        },
      },
      async (request, reply) => {
        const { userId } = requireRecentAuth(request, deps);
        const at = now();
        const document = await withUser(deps.db, userId, async (tx) => {
          // One export at a time per account, so that two requests at once never both pass.
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`export:${userId}`}, 0))`,
          );
          const recent = await tx
            .select({ at: schema.auditLog.occurredAt })
            .from(schema.auditLog)
            .where(
              and(
                eq(schema.auditLog.actorUserId, userId),
                eq(schema.auditLog.action, 'account.exported'),
                gt(schema.auditLog.occurredAt, new Date(at.getTime() - MINUTE_MS)),
              ),
            )
            .orderBy(asc(schema.auditLog.occurredAt));
          if (recent.length >= settings.account.exportPerMinute) {
            const waitMs = recent[0]!.at.getTime() + MINUTE_MS - at.getTime();
            throw new HttpError(429, 'rate_limited', {
              retryAfterSeconds: Math.max(1, Math.ceil(waitMs / 1000)),
            });
          }
          const data = await exportAccount(tx, deps, userId, at);
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'account.exported',
            outcome: 'success',
            targetType: 'user',
            targetId: userId,
            requestId: request.id,
            metadata: {},
          });
          return data;
        });
        return reply
          .header('content-type', 'application/json; charset=utf-8')
          .header('content-disposition', `attachment; filename="job4me-export-${day(at)}.json"`)
          .header('cache-control', 'no-store')
          .send(JSON.stringify(document, null, 2));
      },
    );
  };
}

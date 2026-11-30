import type { Config } from '@job4me/config';
import type { MailLinking } from '@job4me/contracts';
import {
  and,
  type Database,
  eq,
  type Executor,
  recordAudit,
  schema,
  type Transaction,
  withUser,
} from '@job4me/db';
import {
  GMAIL_SEND_SCOPE,
  type GoogleClient,
  MailError,
  type TokenGrant,
  transportFor,
  googleFor,
} from '@job4me/mail';
import { aadFor, decrypt, encrypt } from '@job4me/security';
import type { AppDeps, Keys, MailDeps } from '../../context';
import { HttpError } from '../../errors';

// The linked mailbox (ADR 0023): its refresh token encrypted with the mail-token key and bound to
// the account, the access token asked for each use and kept in memory only. Neither is logged.

const resolved = new WeakMap<AppDeps, MailDeps>();

/** What the mailbox's storage needs: the database and the mail-token key (the CLI has both). */
export interface MailStore {
  db: Database;
  keys: Pick<Keys, 'mailToken'>;
}

/** The mail of this server: what the deps give, else what the environment picks. */
export function mailOf(deps: AppDeps): MailDeps {
  let mail = resolved.get(deps);
  if (!mail) {
    const { smtpHost, smtpPort } = deps.config.settings.mail;
    mail = {
      transport:
        deps.mail?.transport ?? transportFor(deps.config.env, { host: smtpHost, port: smtpPort }),
      google: deps.mail?.google ?? googleFor(deps.config.env),
      client: deps.mail?.client ?? { status: 'absent' },
    };
    resolved.set(deps, mail);
  }
  return mail;
}

/** Google's return to this server: fixed, from the public origin (ADR 0023). */
export function redirectUri(config: Config): string {
  return `${config.settings.app.publicOrigin}/api/mail/oauth/callback`;
}

export function linkingOf(mail: MailDeps): MailLinking {
  if (mail.client.status === 'absent') return 'unconfigured';
  if (mail.client.status === 'invalid') return 'invalid_client';
  return mail.client.client.kind === 'web' ? 'web' : 'command';
}

/** The client of the link from Settings: a « web application » one. */
export function webClient(mail: MailDeps): GoogleClient | null {
  return mail.client.status === 'ready' && mail.client.client.kind === 'web'
    ? mail.client.client
    : null;
}

export async function readAccount(tx: Transaction, userId: string) {
  const [row] = await tx
    .select()
    .from(schema.mailAccounts)
    .where(eq(schema.mailAccounts.userId, userId));
  return row ?? null;
}

const tokenAad = (userId: string) => aadFor('mail_account', 'refresh_token_ciphertext', userId);

export function refreshTokenOf(deps: Pick<MailStore, 'keys'>, row: schema.MailAccountRow): string {
  return decrypt(deps.keys.mailToken, row.refreshTokenCiphertext, tokenAad(row.userId)).toString(
    'utf8',
  );
}

/**
 * What a grant must hold before it is kept: the send scope, a verified address and a refresh
 * token. A grant that falls short is revoked at once: nothing is kept without them.
 */
export async function checkGrant(
  mail: Pick<MailDeps, 'google'>,
  grant: TokenGrant,
): Promise<'missing_scope' | 'unverified' | 'failed' | null> {
  const problem = !grant.scopes.includes(GMAIL_SEND_SCOPE)
    ? 'missing_scope'
    : !grant.email
      ? 'unverified'
      : !grant.refreshToken
        ? 'failed'
        : null;
  if (problem) await mail.google.revoke(grant.refreshToken ?? grant.accessToken);
  return problem;
}

/**
 * Keeps the mailbox of a checked grant, in place of an earlier one; returns the earlier refresh
 * token, to revoke at Google.
 */
export async function saveAccount(
  deps: MailStore,
  userId: string,
  grant: TokenGrant & { refreshToken: string; email: string },
  context: {
    now: Date;
    actorType: 'user' | 'cli';
    via: 'settings' | 'command';
    requestId?: string;
  },
): Promise<string | null> {
  return withUser(deps.db, userId, async (tx) => {
    const existing = await readAccount(tx, userId);
    const values = {
      provider: 'gmail',
      address: grant.email,
      scopes: grant.scopes,
      refreshTokenCiphertext: encrypt(deps.keys.mailToken, grant.refreshToken, tokenAad(userId)),
      keyVersion: 1,
      linkedAt: context.now,
      lastUsedAt: null,
      invalidAt: null,
      updatedAt: context.now,
    };
    if (existing) {
      await tx
        .update(schema.mailAccounts)
        .set(values)
        .where(
          and(eq(schema.mailAccounts.id, existing.id), eq(schema.mailAccounts.userId, userId)),
        );
    } else {
      await tx.insert(schema.mailAccounts).values({ userId, ...values });
    }
    await recordAudit(tx, {
      actorType: context.actorType,
      actorUserId: userId,
      action: 'mail.linked',
      outcome: 'success',
      targetType: 'mail_account',
      ...(context.requestId ? { requestId: context.requestId } : {}),
      metadata: { via: context.via, scopes: grant.scopes.length },
    });
    return existing ? refreshTokenOf(deps, existing) : null;
  });
}

/** Marks the mailbox unusable after Google refused its token: Mehdi links it again. */
async function invalidate(db: Executor, userId: string, now: Date) {
  await db
    .update(schema.mailAccounts)
    .set({ invalidAt: now, updatedAt: now })
    .where(eq(schema.mailAccounts.userId, userId));
}

/** An access token for the linked mailbox, asked of Google now, never stored. */
export async function accessTokenFor(deps: AppDeps, userId: string, now: Date) {
  const mail = mailOf(deps);
  const row = await withUser(deps.db, userId, (tx) => readAccount(tx, userId));
  if (!row) throw new HttpError(409, 'mail_not_linked');
  if (row.invalidAt) throw new HttpError(409, 'mail_link_invalid');
  if (mail.client.status !== 'ready') throw new HttpError(409, 'mail_link_unavailable');
  try {
    const token = await mail.google.refresh({
      client: mail.client.client,
      refreshToken: refreshTokenOf(deps, row),
    });
    return { row, accessToken: token.accessToken };
  } catch (error) {
    if (error instanceof MailError && error.code === 'link_invalid') {
      await withUser(deps.db, userId, async (tx) => {
        await invalidate(tx, userId, now);
        await recordAudit(tx, {
          actorType: 'system',
          actorUserId: userId,
          action: 'mail.link_invalidated',
          outcome: 'failure',
          targetType: 'mail_account',
        });
      });
      throw new HttpError(409, 'mail_link_invalid');
    }
    throw new HttpError(502, 'mail_send_failed');
  }
}

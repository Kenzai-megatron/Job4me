import { type Database, eq, recordAudit, schema, type Transaction, withUser } from '@job4me/db';
import { type GoogleClientFile, type GoogleOAuth, MailError } from '@job4me/mail';
import { aadFor, decrypt } from '@job4me/security';

// The linked mailbox (ADR 0023): its refresh token, encrypted with the mail-token key and bound
// to the account, and an access token asked of Google for each use, kept in memory only.

export async function mailboxOf(tx: Transaction, userId: string) {
  const [row] = await tx
    .select()
    .from(schema.mailAccounts)
    .where(eq(schema.mailAccounts.userId, userId));
  return row ?? null;
}

export const refreshTokenAad = (userId: string) =>
  aadFor('mail_account', 'refresh_token_ciphertext', userId);

export function refreshTokenOf(keys: { mailToken: Buffer }, row: schema.MailAccountRow): string {
  return decrypt(keys.mailToken, row.refreshTokenCiphertext, refreshTokenAad(row.userId)).toString(
    'utf8',
  );
}

/** Why no access token: no mailbox, a token Google refused, no client here, or Google failed. */
export class MailboxError extends Error {
  override name = 'MailboxError';

  constructor(readonly code: 'not_linked' | 'link_invalid' | 'unavailable' | 'failed') {
    super(code);
  }
}

/**
 * An access token for the linked mailbox. A refresh token Google refuses marks the mailbox
 * invalid, audited: Mehdi links it again.
 */
export async function accessTokenFor(input: {
  db: Database;
  keys: { mailToken: Buffer };
  google: GoogleOAuth;
  client: GoogleClientFile;
  userId: string;
  now: Date;
}) {
  const { db, userId } = input;
  const row = await withUser(db, userId, (tx) => mailboxOf(tx, userId));
  if (!row) throw new MailboxError('not_linked');
  if (row.invalidAt) throw new MailboxError('link_invalid');
  if (input.client.status !== 'ready') throw new MailboxError('unavailable');
  try {
    const token = await input.google.refresh({
      client: input.client.client,
      refreshToken: refreshTokenOf(input.keys, row),
    });
    return { row, accessToken: token.accessToken };
  } catch (error) {
    if (error instanceof MailError && error.code === 'link_invalid') {
      await withUser(db, userId, async (tx) => {
        await tx
          .update(schema.mailAccounts)
          .set({ invalidAt: input.now, updatedAt: input.now })
          .where(eq(schema.mailAccounts.userId, userId));
        await recordAudit(tx, {
          actorType: 'system',
          actorUserId: userId,
          action: 'mail.link_invalidated',
          outcome: 'failure',
          targetType: 'mail_account',
        });
      });
      throw new MailboxError('link_invalid');
    }
    throw new MailboxError('failed');
  }
}

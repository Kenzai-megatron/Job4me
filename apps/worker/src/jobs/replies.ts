import {
  and,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  recordAudit,
  schema,
  withUser,
} from '@job4me/db';
import { GMAIL_READ_SCOPE, type GmailReader } from '@job4me/mail';
import { accessTokenFor, MailboxError, mailboxOf } from '@job4me/sending';
import { fill, notify, type SendDeps, texts } from './send';

// The answers of the recruiters (phase 5 plan, section 7; ADR 0025): with the read-only scope, the
// thread of each application sent lately is read, its senders and dates only. A message from
// someone else than Mehdi after the sending makes Job4me propose « réponse reçue »: never set.

const DAY_MS = 86_400_000;

const addressOf = (from: string) => (/<([^>]+)>/.exec(from)?.[1] ?? from).trim().toLowerCase();

export async function checkReplies(deps: SendDeps & { reader: GmailReader }) {
  const now = (deps.now ?? (() => new Date()))();
  const since = new Date(now.getTime() - deps.config.settings.sending.repliesWithinDays * DAY_MS);
  const users = await deps.db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.status, 'active'));
  for (const user of users) {
    const userId = user.id;
    const box = await withUser(deps.db, userId, (tx) => mailboxOf(tx, userId));
    if (!box || box.invalidAt || !box.scopes.includes(GMAIL_READ_SCOPE)) continue;
    const watched = await withUser(deps.db, userId, (tx) =>
      tx
        .select()
        .from(schema.applications)
        .where(
          and(
            eq(schema.applications.userId, userId),
            eq(schema.applications.channel, 'mail'),
            inArray(schema.applications.status, ['sent', 'followed_up']),
            isNotNull(schema.applications.gmailThreadId),
            isNull(schema.applications.replyDetectedAt),
            eq(schema.applications.sentInTestMode, false),
            gte(schema.applications.sentAt, since),
          ),
        ),
    );
    if (watched.length === 0) continue;
    let accessToken: string;
    try {
      ({ accessToken } = await accessTokenFor({
        db: deps.db,
        keys: deps.keys,
        google: deps.mail.google,
        client: deps.mail.client,
        userId,
        now,
      }));
    } catch (error) {
      if (error instanceof MailboxError) continue;
      throw error;
    }
    const own = box.address.toLowerCase();
    for (const row of watched) {
      try {
        const thread = await deps.reader.thread(accessToken, row.gmailThreadId!);
        const answer = thread.find(
          (message) => message.date > (row.sentAt ?? now) && addressOf(message.from) !== own,
        );
        if (!answer) continue;
        await withUser(deps.db, userId, async (tx) => {
          await tx
            .update(schema.applications)
            .set({ replyDetectedAt: answer.date, updatedAt: now })
            .where(and(eq(schema.applications.id, row.id), eq(schema.applications.userId, userId)));
          await recordAudit(tx, {
            actorType: 'system',
            actorUserId: userId,
            action: 'application.reply_detected',
            outcome: 'success',
            targetType: 'application',
            targetId: row.id,
          });
        });
        const t = texts().notifications;
        await notify(deps, userId, {
          title: t.replyTitle,
          body: fill(t.replyBody, { title: row.offerTitle }),
          url: `/applications/${row.id}`,
        });
      } catch (error) {
        deps.logger.warn(
          { err: error instanceof Error ? error.message : 'unknown' },
          'reply check failed',
        );
      }
    }
  }
}

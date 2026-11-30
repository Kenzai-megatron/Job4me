import type { Settings } from '@job4me/config';
import { and, type Database, eq, isNotNull, lt, ne, or, schema, withUser } from '@job4me/db';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Hourly housekeeping: expired challenges, used or expired enrollment links, and sessions
 * closed for longer than the configured retention. The audit log is never purged.
 */
export async function purgeExpired(db: Database, settings: Settings, now: Date = new Date()) {
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const tokenCutoff = new Date(now.getTime() - settings.worker.consumedTokenRetentionDays * DAY_MS);
  const sessionCutoff = new Date(
    now.getTime() - settings.worker.expiredSessionRetentionDays * DAY_MS,
  );

  const challenges = await db
    .delete(schema.authChallenges)
    .where(lt(schema.authChallenges.expiresAt, dayAgo))
    .returning({ id: schema.authChallenges.id });

  const tokens = await db
    .delete(schema.oneTimeTokens)
    .where(
      and(
        lt(schema.oneTimeTokens.createdAt, tokenCutoff),
        or(isNotNull(schema.oneTimeTokens.consumedAt), lt(schema.oneTimeTokens.expiresAt, now)),
      ),
    )
    .returning({ id: schema.oneTimeTokens.id });

  const sessions = await db
    .delete(schema.sessions)
    .where(
      and(
        lt(schema.sessions.lastSeenAt, sessionCutoff),
        or(
          isNotNull(schema.sessions.revokedAt),
          lt(schema.sessions.idleExpiresAt, now),
          lt(schema.sessions.absoluteExpiresAt, now),
        ),
      ),
    )
    .returning({ id: schema.sessions.id });

  return { challenges: challenges.length, tokens: tokens.length, sessions: sessions.length };
}

/**
 * Imports reviewed (or failed) longer ago than the retention of the configuration: their
 * extracted text and their decided proposals are erased (ADR 0010). What Mehdi accepted lives on
 * in the profile; the encrypted file stays until the import is deleted.
 */
export async function purgeImports(db: Database, settings: Settings, now: Date = new Date()) {
  const cutoff = new Date(now.getTime() - settings.imports.extractedRetentionDays * DAY_MS);
  const done = await db
    .select({ id: schema.importRunsDone.id, userId: schema.importRunsDone.userId })
    .from(schema.importRunsDone)
    .where(lt(schema.importRunsDone.updatedAt, cutoff));
  for (const run of done) {
    await withUser(db, run.userId, async (tx) => {
      await tx
        .delete(schema.importProposals)
        .where(
          and(
            eq(schema.importProposals.importRunId, run.id),
            eq(schema.importProposals.userId, run.userId),
            ne(schema.importProposals.decision, 'pending'),
          ),
        );
      await tx
        .update(schema.importRuns)
        .set({ extracted: null, updatedAt: now })
        .where(and(eq(schema.importRuns.id, run.id), eq(schema.importRuns.userId, run.userId)));
    });
  }
  return { imports: done.length };
}

/**
 * The recruiters' data (ADR 0025): the addresses an application went to, kept for the
 * application only, are erased once it rested longer than the retention (12 months, Hypothèse).
 * The application keeps its title, its employer and its history.
 */
export async function purgeRecruiters(db: Database, settings: Settings, now: Date = new Date()) {
  const cutoff = new Date(now.getTime() - settings.sending.recipientRetentionDays * DAY_MS);
  const users = await db.select({ id: schema.users.id }).from(schema.users);
  let erased = 0;
  for (const user of users) {
    const rows = await withUser(db, user.id, (tx) =>
      tx
        .update(schema.applications)
        .set({ recipient: null, sentTo: null, followUpTo: null })
        .where(
          and(
            eq(schema.applications.userId, user.id),
            lt(schema.applications.updatedAt, cutoff),
            or(
              isNotNull(schema.applications.recipient),
              isNotNull(schema.applications.sentTo),
              isNotNull(schema.applications.followUpTo),
            ),
          ),
        )
        .returning({ id: schema.applications.id }),
    );
    erased += rows.length;
  }
  return erased;
}

/**
 * The coach's conversation and strategy notes are kept the days of the configuration (Hypothèse:
 * 90, ADR 0027), then erased one by one.
 */
export async function purgeCoach(db: Database, settings: Settings, now: Date = new Date()) {
  const cutoff = new Date(now.getTime() - settings.ai.coach.retentionDays * DAY_MS);
  const users = await db.select({ id: schema.users.id }).from(schema.users);
  let erased = 0;
  for (const user of users) {
    const rows = await withUser(db, user.id, async (tx) => [
      ...(await tx
        .delete(schema.coachMessages)
        .where(
          and(eq(schema.coachMessages.userId, user.id), lt(schema.coachMessages.createdAt, cutoff)),
        )
        .returning({ id: schema.coachMessages.id })),
      // The strategy notes too; an interview preparation or a draft goes with its application.
      ...(await tx
        .delete(schema.coachDocuments)
        .where(
          and(
            eq(schema.coachDocuments.userId, user.id),
            eq(schema.coachDocuments.kind, 'strategy_note'),
            lt(schema.coachDocuments.createdAt, cutoff),
          ),
        )
        .returning({ id: schema.coachDocuments.id })),
    ]);
    erased += rows.length;
  }
  return erased;
}

import { and, eq, lte, schema, withUser } from '@job4me/db';
import { dueFollowUps, proposeFollowUps, sendFollowUp, verifyStaleFollowUps } from './follow-up';
import { scheduleAutomatic, type SendDeps, sendOne, verifyStale } from './send';

// The turn of the sending queue (ADR 0024 and 0025), every minute.

/** One account's turn of the queue. */
export async function tickFor(deps: SendDeps, userId: string) {
  const now = (deps.now ?? (() => new Date()))();
  await verifyStale(deps, userId, now);
  await verifyStaleFollowUps(deps, userId, now);
  await proposeFollowUps(deps, userId, now);
  await scheduleAutomatic(deps, userId, now);
  const due = await withUser(deps.db, userId, (tx) =>
    tx
      .select({ id: schema.applications.id })
      .from(schema.applications)
      .where(
        and(
          eq(schema.applications.userId, userId),
          eq(schema.applications.status, 'scheduled'),
          lte(schema.applications.scheduledAt, now),
        ),
      )
      .orderBy(schema.applications.scheduledAt),
  );
  // One mail at a time: each one is checked against the mails sent just before it.
  for (const { id } of due) await sendOne(deps, userId, id);
  for (const id of await dueFollowUps(deps, userId, now)) await sendFollowUp(deps, userId, id);
}

/** Every minute: each active account, in turn. */
export async function sendingTick(deps: SendDeps) {
  const users = await deps.db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.status, 'active'));
  for (const user of users) {
    try {
      await tickFor(deps, user.id);
    } catch (error) {
      deps.logger.error({ err: error }, 'sending tick failed');
    }
  }
}

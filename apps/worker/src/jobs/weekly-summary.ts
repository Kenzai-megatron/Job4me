import { eq, schema, withUser } from '@job4me/db';
import { lastWeekNumbers } from '@job4me/sending';
import { fill, notify, type SendDeps, texts } from './send';

// The Monday notification (ADR 0025): the numbers of the week that ended and the actions waiting,
// nothing else: no title of an offer, no name of an employer.

export async function sendWeeklySummaries(deps: SendDeps) {
  const now = (deps.now ?? (() => new Date()))();
  const users = await deps.db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.status, 'active'));
  const t = texts();
  // French plurals: 0 and 1 take the singular.
  const plural = (forms: { one: string; other: string }, count: number) =>
    fill(count < 2 ? forms.one : forms.other, { count: String(count) });
  const week = t.summary.week;
  for (const user of users) {
    const numbers = await withUser(deps.db, user.id, (tx) =>
      lastWeekNumbers(tx, user.id, deps.config.settings, now),
    );
    const parts = [
      plural({ one: week.sent_one, other: week.sent_other }, numbers.sent),
      plural({ one: week.replies_one, other: week.replies_other }, numbers.replies),
      plural({ one: week.interviews_one, other: week.interviews_other }, numbers.interviews),
      plural({ one: week.topOffers_one, other: week.topOffers_other }, numbers.topOffers),
    ];
    const toDo = plural(
      { one: t.notifications.weeklyToDo_one, other: t.notifications.weeklyToDo_other },
      numbers.toDo,
    );
    await notify(deps, user.id, {
      title: t.notifications.weeklyTitle,
      body: `${parts.join(', ')}. ${toDo}`,
      url: '/',
    });
  }
}

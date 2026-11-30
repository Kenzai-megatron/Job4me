import type { Settings } from '@job4me/config';
import {
  and,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  schema,
  sql,
  withUser,
} from '@job4me/db';
import { resources } from '@job4me/i18n';
import type { Logger } from '@job4me/logger';
import { consumeMany } from '@job4me/plans';
import type { PushMessage } from '../notify';

// The selection (specification, section 5, step 9; ADR 0026), after a pass (after the scoring by
// Claude when it is on) and every Monday: the offers of 80 or more not yet proposed, kept by the
// filter, first seen within the window of the configuration, by score then freshness, are
// proposed within the week's quota of the plan. They are named once by a notification (decision
// D7) and shown on the home page; the surplus waits for the next week. An offer Mehdi added
// himself is his: it never waits, nor counts.

const DAY_MS = 86_400_000;

export interface TopOffersDeps {
  db: Database;
  settings: Settings;
  logger: Logger;
  /** Absent without push keys: the offers are still proposed, the home page shows them. */
  notify?: (userId: string, message: PushMessage) => Promise<unknown>;
  now?: () => Date;
}

/** Proposes the best offers of 80 or more within the quota; returns how many, and how many wait. */
export async function proposeOffers(
  deps: TopOffersDeps,
  userId: string,
): Promise<{ proposed: number; waiting: number }> {
  const { threshold, freshDays } = deps.settings.scoring.alert;
  const now = deps.now?.() ?? new Date();
  const offers = schema.offers;
  const scores = schema.offerScores;
  const postings = schema.jobOffers;
  const { proposed, waiting } = await withUser(deps.db, userId, async (tx) => {
    const candidates = await tx
      .select({ id: offers.id })
      .from(offers)
      .innerJoin(scores, eq(scores.offerId, offers.id))
      .where(
        and(
          eq(offers.userId, userId),
          isNull(offers.excludedReason),
          isNull(offers.alertedAt),
          gte(offers.firstSeenAt, new Date(now.getTime() - freshDays * DAY_MS)),
          gte(scores.score, threshold),
          sql`not exists (select 1 from ${postings} where ${postings.offerId} = ${offers.id} and ${postings.origin} = 'manual')`,
        ),
      )
      .orderBy(desc(scores.score), desc(offers.firstSeenAt), desc(offers.id));
    if (candidates.length === 0) return { proposed: [], waiting: 0 };
    const units = await consumeMany(
      tx,
      deps.settings,
      userId,
      'proposed_offer',
      candidates.map((row) => row.id),
      now,
    );
    if (units.refs.length > 0) {
      await tx
        .update(offers)
        .set({ alertedAt: now })
        .where(and(eq(offers.userId, userId), inArray(offers.id, units.refs)));
    }
    return { proposed: units.refs, waiting: candidates.length - units.refs.length };
  });
  if (proposed.length > 0 && deps.notify) {
    const texts = resources.fr.translation.notifications;
    const body = (proposed.length === 1 ? texts.topBody_one : texts.topBody_other)
      .replace('{{count}}', String(proposed.length))
      .replace('{{threshold}}', String(threshold));
    try {
      await deps.notify(userId, { title: texts.topTitle, body, url: '/' });
    } catch (error) {
      deps.logger.warn(
        { err: error instanceof Error ? error.message : 'unknown' },
        'top offers notification failed',
      );
    }
  }
  if (proposed.length > 0 || waiting > 0) {
    deps.logger.info({ proposed: proposed.length, waiting }, 'offers of 80 or more proposed');
  }
  return { proposed: proposed.length, waiting };
}

/** Monday at 00:00, the quotas start again: the offers that waited are proposed (ADR 0026). */
export async function proposeForEveryone(deps: TopOffersDeps): Promise<void> {
  const users = await deps.db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.status, 'active'));
  for (const user of users) await proposeOffers(deps, user.id);
}

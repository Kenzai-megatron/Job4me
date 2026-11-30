import type { Settings } from '@job4me/config';
import type { WeeklySummary } from '@job4me/contracts';
import { and, eq, gte, inArray, isNull, lt, schema, sql, type Transaction } from '@job4me/db';
import { currentPlan, limitOf, weekStart } from '@job4me/plans';
import { mailsSentSince, rulesOf } from './store';

// The summary of the week (phase 5 plan, section 6; ADR 0025): what waits for Mehdi, what is
// scheduled, the quota left, and what the week brought. The home page shows the current week;
// the Monday notification gives the numbers of the week that ended, nothing else.

const count = sql<number>`count(*)::int`;

/** What waits for Mehdi now, whatever the week. */
async function toDoOf(tx: Transaction, userId: string) {
  const rows = await tx
    .select({
      status: schema.applications.status,
      followUp: schema.applications.followUpStatus,
      reply: schema.applications.replyDetectedAt,
    })
    .from(schema.applications)
    .where(eq(schema.applications.userId, userId));
  const of = (status: string) => rows.filter((row) => row.status === status).length;
  return {
    toReview: of('to_review'),
    awaitingApproval: of('awaiting_approval'),
    readyBySite: of('ready'),
    toVerify: of('to_verify') + rows.filter((row) => row.followUp === 'to_verify').length,
    followUps: rows.filter((row) => row.followUp === 'proposed').length,
    replies: rows.filter(
      (row) => row.reply !== null && (row.status === 'sent' || row.status === 'followed_up'),
    ).length,
  };
}

/**
 * What the week from `since` brought, up to `until` for a week that ended: offers, applications,
 * answers, interviews.
 */
async function weekOf(
  tx: Transaction,
  userId: string,
  settings: Settings,
  since: Date,
  until: Date | null,
) {
  const [offers] = await tx
    .select({ count })
    .from(schema.offers)
    .innerJoin(schema.offerScores, eq(schema.offerScores.offerId, schema.offers.id))
    .where(
      and(
        eq(schema.offers.userId, userId),
        isNull(schema.offers.excludedReason),
        gte(schema.offers.firstSeenAt, since),
        ...(until ? [lt(schema.offers.firstSeenAt, until)] : []),
        gte(schema.offerScores.score, settings.scoring.alert.threshold),
      ),
    );
  const [sent] = await tx
    .select({ count })
    .from(schema.applications)
    .where(
      and(
        eq(schema.applications.userId, userId),
        eq(schema.applications.sentInTestMode, false),
        gte(schema.applications.sentAt, since),
        ...(until ? [lt(schema.applications.sentAt, until)] : []),
      ),
    );
  const events = await tx
    .select({ status: schema.applicationEvents.toStatus, count })
    .from(schema.applicationEvents)
    .where(
      and(
        eq(schema.applicationEvents.userId, userId),
        inArray(schema.applicationEvents.toStatus, ['replied', 'interview', 'offer']),
        gte(schema.applicationEvents.createdAt, since),
        ...(until ? [lt(schema.applicationEvents.createdAt, until)] : []),
      ),
    )
    .groupBy(schema.applicationEvents.toStatus);
  const of = (status: string) => events.find((row) => row.status === status)?.count ?? 0;
  return {
    topOffers: offers?.count ?? 0,
    sent: sent?.count ?? 0,
    replies: of('replied'),
    interviews: of('interview'),
    offers: of('offer'),
  };
}

export async function weeklySummary(
  tx: Transaction,
  userId: string,
  settings: Settings,
  now: Date,
): Promise<WeeklySummary> {
  const since = weekStart(now, settings.plans.timeZone);
  const rules = await rulesOf(tx, userId, settings);
  const mails = await tx
    .select({
      id: schema.applications.id,
      title: schema.applications.offerTitle,
      status: schema.applications.status,
      scheduledAt: schema.applications.scheduledAt,
      followUp: schema.applications.followUpStatus,
      followUpAt: schema.applications.followUpScheduledAt,
    })
    .from(schema.applications)
    .where(eq(schema.applications.userId, userId));
  const scheduled = [
    ...mails
      .filter((row) => row.status === 'scheduled' && row.scheduledAt)
      .map((row) => ({
        id: row.id,
        title: row.title,
        kind: 'mail' as const,
        at: row.scheduledAt!,
      })),
    ...mails
      .filter((row) => row.followUp === 'scheduled' && row.followUpAt)
      .map((row) => ({
        id: row.id,
        title: row.title,
        kind: 'follow_up' as const,
        at: row.followUpAt!,
      })),
  ]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, 10)
    .map((item) => ({ ...item, at: item.at.toISOString() }));
  return {
    weekStart: since.toISOString(),
    toDo: await toDoOf(tx, userId),
    scheduled,
    quota: {
      sent: await mailsSentSince(tx, userId, since),
      quota: limitOf(await currentPlan(tx, settings, userId), 'mail'),
    },
    stopped: rules.stoppedAt !== null,
    suspended: rules.suspendedAt !== null,
    week: await weekOf(tx, userId, settings, since, null),
  };
}

/** The week that ended at the last Monday, for the Monday notification: numbers only. */
export async function lastWeekNumbers(
  tx: Transaction,
  userId: string,
  settings: Settings,
  now: Date,
) {
  const until = weekStart(now, settings.plans.timeZone);
  const since = weekStart(new Date(until.getTime() - 3_600_000), settings.plans.timeZone);
  const toDo = await toDoOf(tx, userId);
  return {
    ...(await weekOf(tx, userId, settings, since, until)),
    toDo: Object.values(toDo).reduce((sum, value) => sum + value, 0),
  };
}

import type { Settings } from '@job4me/config';
import type { SendRulesValues } from '@job4me/contracts';
import { and, eq, gte, isNotNull, schema, sql, type Transaction } from '@job4me/db';

// Mehdi's sending rules (ADR 0024): his row, else the configuration's defaults. The API and the
// queue read them the same way.

export interface StoredRules extends SendRulesValues {
  stoppedAt: Date | null;
  suspendedAt: Date | null;
}

export function defaultRules(settings: Settings): SendRulesValues {
  const defaults = settings.sending.defaults;
  return {
    automatic: false,
    testMode: true,
    minScore: defaults.minScore,
    windowDays: [...defaults.windowDays],
    windowStartHour: defaults.windowStartHour,
    windowEndHour: defaults.windowEndHour,
    cancelDelayMinutes: defaults.cancelDelayMinutes,
    companyIntervalDays: defaults.companyIntervalDays,
    excludedKeywords: [],
    attachDocx: false,
  };
}

export async function rulesOf(
  tx: Transaction,
  userId: string,
  settings: Settings,
): Promise<StoredRules> {
  const [row] = await tx.select().from(schema.sendRules).where(eq(schema.sendRules.userId, userId));
  if (!row) return { ...defaultRules(settings), stoppedAt: null, suspendedAt: null };
  return {
    automatic: row.automatic,
    testMode: row.testMode,
    minScore: row.minScore,
    windowDays: row.windowDays,
    windowStartHour: row.windowStartHour,
    windowEndHour: row.windowEndHour,
    cancelDelayMinutes: row.cancelDelayMinutes,
    companyIntervalDays: row.companyIntervalDays,
    excludedKeywords: row.excludedKeywords,
    attachDocx: row.attachDocx,
    stoppedAt: row.stoppedAt,
    suspendedAt: row.suspendedAt,
  };
}

/** Writes Mehdi's rules, or the stop and the suspension, creating his row on first use. */
export async function writeRules(
  tx: Transaction,
  userId: string,
  settings: Settings,
  values: Partial<StoredRules>,
  now: Date,
) {
  const current = await rulesOf(tx, userId, settings);
  const next = { ...current, ...values };
  await tx
    .insert(schema.sendRules)
    .values({ userId, ...next, updatedAt: now })
    .onConflictDoUpdate({
      target: schema.sendRules.userId,
      set: { ...values, updatedAt: now },
    });
  return next;
}

/** Mails sent since a moment; `realOnly` leaves out the test mails (the quota counts real ones). */
export async function mailsSentSince(
  tx: Transaction,
  userId: string,
  since: Date,
  options: { realOnly: boolean } = { realOnly: true },
) {
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.applications)
    .where(
      and(
        eq(schema.applications.userId, userId),
        eq(schema.applications.channel, 'mail'),
        isNotNull(schema.applications.sentAt),
        gte(schema.applications.sentAt, since),
        ...(options.realOnly ? [eq(schema.applications.sentInTestMode, false)] : []),
      ),
    );
  return row?.count ?? 0;
}

/**
 * Every mail that left since a moment, test ones and follow-ups included: the suspension counts
 * them all (an anomaly is an anomaly, ADR 0024).
 */
export async function sendsSince(tx: Transaction, userId: string, since: Date) {
  const applications = await mailsSentSince(tx, userId, since, { realOnly: false });
  const [followUps] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.applications)
    .where(
      and(
        eq(schema.applications.userId, userId),
        eq(schema.applications.followUpStatus, 'sent'),
        gte(schema.applications.followedUpAt, since),
      ),
    );
  return applications + (followUps?.count ?? 0);
}

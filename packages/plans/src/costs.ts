import type { Settings } from '@job4me/config';
import type { PlanName } from '@job4me/contracts';
import { and, eq, gte, lt, schema, sql, type Transaction } from '@job4me/db';
import { eurOf } from './budget';
import { weekStart } from './week';

// The real cost of each plan (criterion 3 of phase 6; decision D3): every week, what the AI cost
// by usage, the units the quotas counted, and what Basic would have cost on the same week, from
// its real unit costs: the scoring of an offer, the writing of a dossier, and no coach.

export interface WeekCost {
  weekStart: Date;
  /** The plans the calls of the week ran under. */
  plans: PlanName[];
  totalEur: number;
  byUsage: Array<{ usage: string; eur: number; calls: number }>;
  units: { proposedOffers: number; dossiers: number; aiScoredOffers: number; mails: number };
  /** Basic on the same week: its quotas applied to the real unit costs. */
  basicEstimateEur: number;
}

const SCORING = ['scoring_quick', 'scoring_detailed'];
const WRITING = ['document_writing', 'document_check'];
const COACH = ['coach_chat', 'coach_interview', 'coach_follow_up', 'coach_strategy', 'coach_check'];

/** The weeks from the current one back, Monday 00:00 to Monday 00:00 in Brussels. */
export async function weeklyCosts(
  tx: Transaction,
  settings: Settings,
  userId: string,
  weeks: number,
  now: Date,
): Promise<WeekCost[]> {
  const timeZone = settings.plans.timeZone;
  const result: WeekCost[] = [];
  let end: Date | null = null;
  let start = weekStart(now, timeZone);
  for (let index = 0; index < weeks; index += 1) {
    const window = and(
      eq(schema.aiCalls.userId, userId),
      gte(schema.aiCalls.createdAt, start),
      ...(end ? [lt(schema.aiCalls.createdAt, end)] : []),
    );
    const rows = await tx
      .select({
        usage: schema.aiCalls.usage,
        usd: sql<number>`coalesce(sum(${schema.aiCalls.costUsd}), 0)::float8`,
        calls: sql<number>`(count(*) filter (where ${schema.aiCalls.status} not in ('blocked', 'disabled')))::int`,
      })
      .from(schema.aiCalls)
      .where(window)
      .groupBy(schema.aiCalls.usage);
    const plans = await tx
      .selectDistinct({ plan: schema.aiCalls.plan })
      .from(schema.aiCalls)
      .where(window);
    const counted = await tx
      .select({ kind: schema.quotaUsage.kind, count: sql<number>`count(*)::int` })
      .from(schema.quotaUsage)
      .where(and(eq(schema.quotaUsage.userId, userId), eq(schema.quotaUsage.weekStart, start)))
      .groupBy(schema.quotaUsage.kind);
    const [mails] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.applications)
      .where(
        and(
          eq(schema.applications.userId, userId),
          eq(schema.applications.channel, 'mail'),
          eq(schema.applications.sentInTestMode, false),
          gte(schema.applications.sentAt, start),
          ...(end ? [lt(schema.applications.sentAt, end)] : []),
        ),
      );
    const unit = (kind: string) => counted.find((row) => row.kind === kind)?.count ?? 0;
    const units = {
      proposedOffers: unit('proposed_offer'),
      dossiers: unit('dossier'),
      aiScoredOffers: unit('ai_scored_offer'),
      mails: mails?.count ?? 0,
    };
    const usd = (names: readonly string[]) =>
      rows.filter((row) => names.includes(row.usage)).reduce((sum, row) => sum + row.usd, 0);
    const total = rows.reduce((sum, row) => sum + row.usd, 0);
    const basic = settings.plans.basic.quotas;
    const perOffer = units.aiScoredOffers > 0 ? usd(SCORING) / units.aiScoredOffers : 0;
    const perDossier = units.dossiers > 0 ? usd(WRITING) / units.dossiers : 0;
    const others = total - usd(SCORING) - usd(WRITING) - usd(COACH);
    const basicUsd =
      perOffer * Math.min(units.aiScoredOffers, basic.aiScoredOffers) +
      perDossier * Math.min(units.dossiers, basic.dossiers) +
      others;
    result.push({
      weekStart: start,
      plans: plans.flatMap((row) => (row.plan ? [row.plan as PlanName] : [])),
      totalEur: eurOf(settings, total),
      byUsage: rows
        .map((row) => ({ usage: row.usage, eur: eurOf(settings, row.usd), calls: row.calls }))
        .sort((a, b) => b.eur - a.eur),
      units,
      basicEstimateEur: eurOf(settings, basicUsd),
    });
    end = start;
    // The Monday before: an hour before this one is always in the previous week.
    start = weekStart(new Date(start.getTime() - 3_600_000), timeZone);
  }
  return result;
}

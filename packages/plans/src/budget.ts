import type { Settings } from '@job4me/config';
import type { Plan } from '@job4me/contracts';
import { and, eq, gte, schema, sql, type Transaction } from '@job4me/db';
import { monthStart, weekStart } from './week';

// The AI caps of ADR 0026 are in euros; Anthropic's prices, and the ai_call log, in dollars. The
// conversion uses the cautious rate of the configuration (Hypothèse).

/** Dollars into euros, at the rate of the configuration. */
export function eurOf(settings: Settings, usd: number): number {
  return usd * settings.ai.eurPerUsd;
}

/** The caps an AI call is checked against, in dollars: the plan's week, every account's month. */
export function capsInUsd(settings: Settings, plan: Plan): { weekly: number; monthly: number } {
  return {
    weekly: plan.aiWeeklyCapEur / settings.ai.eurPerUsd,
    monthly: settings.ai.caps.globalMonthlyEur / settings.ai.eurPerUsd,
  };
}

/**
 * What the AI cost, in dollars: the account since Monday, every account since the first of the
 * month with the reservations under way (a function of the database returns the total alone).
 */
export async function aiSpend(
  tx: Transaction,
  settings: Settings,
  userId: string,
  now: Date,
): Promise<{ weekUsd: number; monthUsd: number }> {
  const [week] = await tx
    .select({ spent: sql<number>`coalesce(sum(${schema.aiCalls.costUsd}), 0)::float8` })
    .from(schema.aiCalls)
    .where(
      and(
        eq(schema.aiCalls.userId, userId),
        gte(schema.aiCalls.createdAt, weekStart(now, settings.plans.timeZone)),
      ),
    );
  const month = await tx.execute<{ total: number }>(
    sql`select ai_spend_since(${monthStart(now, settings.plans.timeZone)}) as total`,
  );
  return { weekUsd: week?.spent ?? 0, monthUsd: Number(month.rows[0]?.total ?? 0) };
}

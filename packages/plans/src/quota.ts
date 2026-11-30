import type { Settings } from '@job4me/config';
import type { Plan, QuotaKind } from '@job4me/contracts';
import { and, eq, schema, sql, type Transaction } from '@job4me/db';
import { currentPlan } from './plans';
import { weekStart } from './week';

// The quota engine (ADR 0026), on the server: a unit is read and written in the transaction of
// the action it allows, under a lock per account and kind, so that two requests at once never both
// take the last unit. The mails are not units: they are counted from the mails that left.

/** The kinds the engine counts unit by unit. */
export type UnitKind = Exclude<QuotaKind, 'mail'>;

const LIMITS: Record<QuotaKind, keyof Plan['quotas']> = {
  proposed_offer: 'proposedOffers',
  dossier: 'dossiers',
  mail: 'mails',
  ai_scored_offer: 'aiScoredOffers',
};

/** The weekly limit of a kind in a plan. */
export function limitOf(plan: Plan, kind: QuotaKind): number {
  return plan.quotas[LIMITS[kind]];
}

export type Consumption =
  { ok: true; counted: boolean } | { ok: false; used: number; limit: number };

/** The units of a kind the account used in the week of `now`. */
export async function unitsUsed(
  tx: Transaction,
  settings: Settings,
  userId: string,
  kind: UnitKind,
  now: Date,
): Promise<number> {
  const [row] = await tx
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.quotaUsage)
    .where(
      and(
        eq(schema.quotaUsage.userId, userId),
        eq(schema.quotaUsage.kind, kind),
        eq(schema.quotaUsage.weekStart, weekStart(now, settings.plans.timeZone)),
      ),
    );
  return row?.count ?? 0;
}

/** Holds the quota of this account and kind until the transaction ends. */
async function lock(tx: Transaction, userId: string, kind: UnitKind) {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`quota:${userId}:${kind}`}, 0))`,
  );
}

/**
 * Counts one unit of `kind` for `ref` (an offer, a dossier) in the week of `now`, within the
 * quota of the plan in force. The same object counts once a week: asked again, it is allowed
 * without a new unit. Refused when the week's units reach the limit.
 */
export async function consume(
  tx: Transaction,
  settings: Settings,
  userId: string,
  kind: UnitKind,
  ref: string,
  now: Date,
): Promise<Consumption> {
  const allowed = await consumeMany(tx, settings, userId, kind, [ref], now);
  if (allowed.refs.length === 1) return { ok: true, counted: allowed.counted.length === 1 };
  return { ok: false, used: allowed.used, limit: allowed.limit };
}

/**
 * Counts units for several objects at once, in their order, as long as the quota lasts: the
 * objects already counted this week pass without a new unit. Returns the objects allowed, those
 * newly counted, and the week's units and limit after them.
 */
export async function consumeMany(
  tx: Transaction,
  settings: Settings,
  userId: string,
  kind: UnitKind,
  refs: readonly string[],
  now: Date,
): Promise<{ refs: string[]; counted: string[]; used: number; limit: number }> {
  await lock(tx, userId, kind);
  const week = weekStart(now, settings.plans.timeZone);
  const plan = await currentPlan(tx, settings, userId);
  const limit = limitOf(plan, kind);
  const rows = await tx
    .select({ ref: schema.quotaUsage.ref })
    .from(schema.quotaUsage)
    .where(
      and(
        eq(schema.quotaUsage.userId, userId),
        eq(schema.quotaUsage.kind, kind),
        eq(schema.quotaUsage.weekStart, week),
      ),
    );
  const known = new Set(rows.map((row) => row.ref));
  let used = known.size;
  const allowed: string[] = [];
  const counted: string[] = [];
  for (const ref of new Set(refs)) {
    if (known.has(ref)) {
      allowed.push(ref);
    } else if (used < limit) {
      allowed.push(ref);
      counted.push(ref);
      used += 1;
    }
  }
  if (counted.length > 0) {
    await tx
      .insert(schema.quotaUsage)
      .values(counted.map((ref) => ({ userId, kind, weekStart: week, ref, plan: plan.name })));
  }
  return { refs: allowed, counted, used, limit };
}

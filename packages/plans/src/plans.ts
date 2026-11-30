import type { Settings } from '@job4me/config';
import type { Plan, PlanName } from '@job4me/contracts';
import { desc, eq, recordAudit, schema, type Transaction } from '@job4me/db';

// The plan of an account (ADR 0026): its row, else the default of the configuration (decision D1).
// The plan is always read from the database, never taken from the browser.

export type PlanSettings = Settings['plans']['basic'];

export class PlanError extends Error {
  override name = 'PlanError';

  constructor(readonly code: 'payment_unavailable') {
    super(code);
  }
}

/** A plan of the configuration, with its name. */
export function planOf(settings: Settings, name: PlanName): Plan {
  return { name, ...settings.plans[name] };
}

export interface Subscription {
  plan: PlanName;
  /** When the plan in force began; null while the account keeps the default plan. */
  since: Date | null;
}

export async function subscriptionOf(
  tx: Transaction,
  settings: Settings,
  userId: string,
): Promise<Subscription> {
  const [row] = await tx
    .select({ plan: schema.subscriptions.plan, since: schema.subscriptions.since })
    .from(schema.subscriptions)
    .where(eq(schema.subscriptions.userId, userId));
  return row
    ? { plan: row.plan as PlanName, since: row.since }
    : { plan: settings.plans.default, since: null };
}

/** The plan in force for the account, with its quotas, cap and functions. */
export async function currentPlan(
  tx: Transaction,
  settings: Settings,
  userId: string,
): Promise<Plan> {
  return planOf(settings, (await subscriptionOf(tx, settings, userId)).plan);
}

/** The changes of plan, the latest first. */
export async function planHistory(tx: Transaction, userId: string, limit = 20) {
  const rows = await tx
    .select()
    .from(schema.subscriptionEvents)
    .where(eq(schema.subscriptionEvents.userId, userId))
    .orderBy(desc(schema.subscriptionEvents.createdAt), desc(schema.subscriptionEvents.id))
    .limit(limit);
  return rows.map((row) => ({
    at: row.createdAt,
    from: row.fromPlan as PlanName | null,
    to: row.toPlan as PlanName,
    priceEur: row.priceCents / 100,
    simulated: row.simulated,
  }));
}

/**
 * A change of plan paid by a simulated payment: no card, no provider (ADR 0026). It takes effect
 * at once; what the week already used stays counted. Returns false when the plan is already the
 * one asked for.
 */
export async function changePlan(
  tx: Transaction,
  settings: Settings,
  userId: string,
  plan: PlanName,
  context: { now: Date; requestId?: string },
): Promise<boolean> {
  if (!settings.plans.simulatedPayment) throw new PlanError('payment_unavailable');
  const current = await subscriptionOf(tx, settings, userId);
  if (current.plan === plan) return false;
  await tx
    .insert(schema.subscriptions)
    .values({ userId, plan, since: context.now, updatedAt: context.now })
    .onConflictDoUpdate({
      target: schema.subscriptions.userId,
      set: { plan, since: context.now, updatedAt: context.now },
    });
  await tx.insert(schema.subscriptionEvents).values({
    userId,
    fromPlan: current.plan,
    toPlan: plan,
    priceCents: Math.round(settings.plans[plan].priceEur * 100),
    simulated: true,
    createdAt: context.now,
    updatedAt: context.now,
  });
  await recordAudit(tx, {
    actorType: 'user',
    actorUserId: userId,
    action: 'subscription.changed',
    outcome: 'success',
    targetType: 'subscription',
    ...(context.requestId ? { requestId: context.requestId } : {}),
    metadata: { from: current.plan, to: plan, simulated: true },
  });
  return true;
}

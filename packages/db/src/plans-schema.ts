import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { at, common, ownerPolicy } from './profile-schema';

// Phase 6 plans (plan, sections 3 and 9; ADR 0026): the plan of each account, the journal of its
// changes, and the units its weekly quotas count. Row-level security as for the profile.

const PLANS = sql`('basic', 'premium')`;

/** The plan in force; without a row, the default of the configuration (decision D1). */
export const subscriptions = pgTable(
  'subscription',
  {
    ...common(),
    plan: text('plan').notNull(),
    /** When the plan in force began. */
    since: at('since').notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('subscription_user_idx').on(t.userId),
    check('subscription_plan_check', sql`${t.plan} in ${PLANS}`),
    ownerPolicy('subscription'),
  ],
);

/** Each change of plan, with the price of the moment: written once, never rewritten. */
export const subscriptionEvents = pgTable(
  'subscription_event',
  {
    ...common(),
    fromPlan: text('from_plan'),
    toPlan: text('to_plan').notNull(),
    /** The monthly price of the new plan, VAT included, in cents. */
    priceCents: integer('price_cents').notNull(),
    /** No card, no provider: true until a real payment exists (ADR 0026). */
    simulated: boolean('simulated').notNull().default(true),
  },
  (t) => [
    index('subscription_event_user_idx').on(t.userId, t.createdAt),
    check('subscription_event_to_check', sql`${t.toPlan} in ${PLANS}`),
    check('subscription_event_from_check', sql`${t.fromPlan} is null or ${t.fromPlan} in ${PLANS}`),
    check('subscription_event_price_check', sql`${t.priceCents} >= 0`),
    ownerPolicy('subscription_event'),
  ],
);

/**
 * One unit a weekly quota counts (the specification's usage_counter): an offer proposed, a
 * dossier, an offer scored by Claude. Unique per account, kind, week and object: the same offer
 * never counts twice in a week. Written once, never rewritten.
 */
export const quotaUsage = pgTable(
  'quota_usage',
  {
    ...common(),
    kind: text('kind').notNull(),
    /** Monday 00:00, Brussels time, of the week the unit counts in. */
    weekStart: at('week_start').notNull(),
    /** The offer or the dossier counted. */
    ref: uuid('ref').notNull(),
    /** The plan in force when the unit was used: the cost of each plan is measured with it. */
    plan: text('plan').notNull(),
  },
  (t) => [
    uniqueIndex('quota_usage_unit_idx').on(t.userId, t.kind, t.weekStart, t.ref),
    index('quota_usage_week_idx').on(t.userId, t.weekStart, t.kind),
    check(
      'quota_usage_kind_check',
      sql`${t.kind} in ('proposed_offer', 'dossier', 'ai_scored_offer')`,
    ),
    check('quota_usage_plan_check', sql`${t.plan} in ${PLANS}`),
    ownerPolicy('quota_usage'),
  ],
);

export type SubscriptionRow = typeof subscriptions.$inferSelect;
export type QuotaUsageRow = typeof quotaUsage.$inferSelect;

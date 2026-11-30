import { z } from 'zod';

// The plans Basic and Premium (phase 6 plan, section 3; ADR 0026): sets of ceilings while Job4me
// serves Mehdi alone. A change of plan is a simulated payment.

export const planNames = ['basic', 'premium'] as const;
export type PlanName = (typeof planNames)[number];

/** What a week counts: the units of the quota engine, and the mails (counted from the sent ones). */
export const quotaKinds = ['proposed_offer', 'dossier', 'mail', 'ai_scored_offer'] as const;
export type QuotaKind = (typeof quotaKinds)[number];

const planSchema = z.object({
  name: z.enum(planNames),
  priceEur: z.number(),
  quotas: z.object({
    proposedOffers: z.number().int(),
    dossiers: z.number().int(),
    mails: z.number().int(),
    aiScoredOffers: z.number().int(),
  }),
  aiWeeklyCapEur: z.number(),
  features: z.object({ coach: z.boolean(), roleSuggestions: z.boolean() }),
});
export type Plan = z.infer<typeof planSchema>;

export const subscriptionViewSchema = z.object({
  plan: z.enum(planNames),
  /** When the plan in force began; null while the account keeps the default plan. */
  since: z.string().nullable(),
  /** Changing plan is a simulated payment; false: refused (commercial use). */
  simulatedPayment: z.boolean(),
  plans: z.array(planSchema),
  history: z.array(
    z.object({
      at: z.string(),
      from: z.enum(planNames).nullable(),
      to: z.enum(planNames),
      priceEur: z.number(),
      simulated: z.boolean(),
    }),
  ),
});
export type SubscriptionView = z.infer<typeof subscriptionViewSchema>;

export const subscriptionChangeSchema = z.object({ plan: z.enum(planNames) }).strict();
export type SubscriptionChange = z.infer<typeof subscriptionChangeSchema>;

export const usageViewSchema = z.object({
  plan: z.enum(planNames),
  /** Monday 00:00 (Brussels) of the current week, and of the next one: the reset. */
  weekStart: z.string(),
  nextReset: z.string(),
  quotas: z.array(
    z.object({ kind: z.enum(quotaKinds), used: z.number().int(), limit: z.number().int() }),
  ),
  /** The AI spending in euros: the account's week against its plan, every account's month. */
  ai: z.object({
    weekEur: z.number().min(0),
    weeklyCapEur: z.number(),
    monthEur: z.number().min(0),
    monthlyCapEur: z.number(),
  }),
});
export type UsageView = z.infer<typeof usageViewSchema>;

/** The real cost of the plans, week by week (decision D3 of phase 6). */
export const usageCostsSchema = z.object({
  weeks: z.array(
    z.object({
      weekStart: z.string(),
      plans: z.array(z.enum(planNames)),
      totalEur: z.number(),
      byUsage: z.array(z.object({ usage: z.string(), eur: z.number(), calls: z.number().int() })),
      units: z.object({
        proposedOffers: z.number().int(),
        dossiers: z.number().int(),
        aiScoredOffers: z.number().int(),
        mails: z.number().int(),
      }),
      basicEstimateEur: z.number(),
    }),
  ),
});
export type UsageCosts = z.infer<typeof usageCostsSchema>;

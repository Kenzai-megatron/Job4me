import type { SubscriptionView, UsageCosts, UsageView } from '@job4me/contracts';
import { queryOptions } from '@tanstack/react-query';
import { api } from './client';

/** Settings > Abonnement (ADR 0026): the plan in force, the plans, the changes of plan. */
export const subscriptionQuery = queryOptions({
  queryKey: ['plans', 'subscription'],
  queryFn: () => api.get<SubscriptionView>('/api/subscription'),
});

/** The quotas of the week: what was used, and the limit of the plan in force. */
export const usageQuery = queryOptions({
  queryKey: ['plans', 'usage'],
  queryFn: () => api.get<UsageView>('/api/usage'),
});

/** The real cost of each week, by usage, and Basic on the same week (decision D3). */
export const usageCostsQuery = queryOptions({
  queryKey: ['plans', 'costs'],
  queryFn: () => api.get<UsageCosts>('/api/usage/costs'),
});

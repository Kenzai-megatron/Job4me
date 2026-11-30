import type { WeeklySummary } from '@job4me/contracts';
import { queryOptions } from '@tanstack/react-query';
import { api } from './client';

/** The summary of the week on the home page (ADR 0025). */
export const summaryQuery = queryOptions({
  queryKey: ['summary', 'week'],
  queryFn: () => api.get<WeeklySummary>('/api/summary'),
});

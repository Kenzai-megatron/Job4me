import type { CoachView } from '@job4me/contracts';
import { queryOptions } from '@tanstack/react-query';
import { api } from './client';

/** The coach's conversation (ADR 0027): read again every two seconds while a reply is coming. */
export const coachQuery = queryOptions({
  queryKey: ['coach'],
  queryFn: () => api.get<CoachView>('/api/coach'),
  refetchInterval: (query) => (query.state.data?.pending ? 2000 : false),
});

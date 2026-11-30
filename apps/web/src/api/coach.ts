import type { ApplicationCoach, CoachView } from '@job4me/contracts';
import { queryOptions } from '@tanstack/react-query';
import { api } from './client';

/** The coach's conversation (ADR 0027): read again every two seconds while a reply is coming. */
export const coachQuery = queryOptions({
  queryKey: ['coach'],
  queryFn: () => api.get<CoachView>('/api/coach'),
  refetchInterval: (query) => (query.state.data?.pending ? 2000 : false),
});

/** The coach's documents of an application: read again every two seconds while one is coming. */
export function applicationCoachQuery(id: string) {
  return queryOptions({
    queryKey: ['coach', 'application', id],
    queryFn: () => api.get<ApplicationCoach>(`/api/applications/${id}/coach`),
    refetchInterval: (query) => {
      const data = query.state.data;
      const pending = (status: string | undefined) => status === 'queued' || status === 'running';
      return data && (pending(data.interview?.status) || pending(data.followUp?.status))
        ? 2000
        : false;
    },
  });
}

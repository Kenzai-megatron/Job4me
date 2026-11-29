import type { Application, ApplicationList } from '@job4me/contracts';
import { queryOptions } from '@tanstack/react-query';
import { api } from './client';

/** The applications (phase 5 plan, section 6), or the one of a dossier. */
export function applicationsQuery(dossierId?: string) {
  return queryOptions({
    queryKey: ['applications', 'list', dossierId ?? 'all'],
    queryFn: () =>
      api.get<ApplicationList>(
        dossierId ? `/api/applications?dossierId=${dossierId}` : '/api/applications',
      ),
  });
}

export function applicationQuery(id: string) {
  return queryOptions({
    queryKey: ['applications', 'item', id],
    queryFn: () => api.get<Application>(`/api/applications/${id}`),
  });
}

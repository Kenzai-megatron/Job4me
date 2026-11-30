import type { SendRulesView } from '@job4me/contracts';
import { queryOptions } from '@tanstack/react-query';
import { api } from './client';

/** Settings > Envois (ADR 0024): Mehdi's rules, the quota and the stop. */
export const sendRulesQuery = queryOptions({
  queryKey: ['sending', 'rules'],
  queryFn: () => api.get<SendRulesView>('/api/send-rules'),
});

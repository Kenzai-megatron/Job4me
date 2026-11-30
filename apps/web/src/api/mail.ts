import type { MailStatus } from '@job4me/contracts';
import { queryOptions } from '@tanstack/react-query';
import { api } from './client';

/** The mailbox of Settings (ADR 0023): its transport, its link and where a test goes. */
export const mailStatusQuery = queryOptions({
  queryKey: ['mail', 'status'],
  queryFn: () => api.get<MailStatus>('/api/mail-account'),
});

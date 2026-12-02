import type { AdminUser } from '@job4me/contracts';
import { queryOptions } from '@tanstack/react-query';
import { api } from './client';

/** The admin space (ADR 0031): the accounts of this machine, test profiles first. */
export const adminUsersQuery = queryOptions({
  queryKey: ['admin', 'users'],
  queryFn: () => api.get<{ users: AdminUser[] }>('/api/admin/users'),
});

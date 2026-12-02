import { z } from 'zod';

// The admin space (phase 8 plan; ADR 0031): Mehdi's account manages test profiles.

/** One account, as the admin space lists it. */
export const adminUserSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  email: z.string(),
  isTest: z.boolean(),
  /** The administrator's own account. */
  isSelf: z.boolean(),
  createdAt: z.iso.datetime(),
  offers: z.number().int(),
  lastPassAt: z.iso.datetime().nullable(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;

export const adminUsersResponseSchema = z.object({ users: z.array(adminUserSchema) });

export const adminCreateTestUserRequestSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
});

export const adminDeleteTestUserRequestSchema = z.object({
  /** The profile's name typed again, exactly. */
  confirmName: z.string().max(80),
});

export const adminUserIdParamsSchema = z.object({ id: z.uuid() });

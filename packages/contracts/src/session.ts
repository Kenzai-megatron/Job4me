import { z } from 'zod';

/** What the interface learns on load: signed in or not, who, and the CSRF token to send back. */
export const sessionStateSchema = z.object({
  authenticated: z.boolean(),
  csrfToken: z.string(),
  user: z
    .object({
      displayName: z.string(),
      locale: z.string(),
      timeZone: z.string(),
      /** The administrator sees the admin space (ADR 0031). */
      isAdmin: z.boolean().optional(),
    })
    .optional(),
  /** The test profile the administrator has opened (ADR 0031): every page works for it. */
  acting: z.object({ id: z.uuid(), displayName: z.string() }).optional(),
});

export type SessionState = z.infer<typeof sessionStateSchema>;

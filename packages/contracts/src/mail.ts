import { z } from 'zod';

// The mailbox Job4me sends from (phase 5 plan, section 4; ADR 0023): its transport, how it is
// linked, and the outcome of a link, shown on the Settings screen.

/** Gmail in production, Mailpit in development, simulated in tests: the environment decides. */
export const mailTransports = ['gmail', 'mailpit', 'simulated'] as const;
export type MailTransportKind = (typeof mailTransports)[number];

/**
 * How the mailbox gets linked on this server: from Settings (a « web application » client), by
 * the mail:connect command (a « desktop app » client), not yet (no client), or not at all (the
 * file in secrets/ is not a Google OAuth client).
 */
export const mailLinkings = ['web', 'command', 'unconfigured', 'invalid_client'] as const;
export type MailLinking = (typeof mailLinkings)[number];

/** Where Google's return leads: the link made, or why not. */
export const mailLinkOutcomes = [
  'done',
  'cancelled',
  'expired',
  'refused',
  'failed',
  'missing_scope',
  'unverified',
] as const;
export type MailLinkOutcome = (typeof mailLinkOutcomes)[number];

export const mailAccountSchema = z.object({
  address: z.string(),
  scopes: z.array(z.string()),
  linkedAt: z.string(),
  lastUsedAt: z.string().nullable(),
  /** False once Google refused its token (revoked from the Google account): link it again. */
  valid: z.boolean(),
});
export type MailAccount = z.infer<typeof mailAccountSchema>;

export const mailStatusSchema = z.object({
  transport: z.enum(mailTransports),
  linking: z.enum(mailLinkings),
  account: mailAccountSchema.nullable(),
  /** Where « Envoyer un test » goes: the linked mailbox, or the account's address. */
  testAddress: z.string().nullable(),
  /** The alerts (decision D3): the alias to subscribe with, and whether reading is granted. */
  alerts: z.object({ alias: z.string().nullable(), granted: z.boolean() }),
});
export type MailStatus = z.infer<typeof mailStatusSchema>;

export const mailLinkStartSchema = z.object({ url: z.string() });
/** Linking asks for the send scope; the reading of the alerts is asked for apart (D3). */
export const mailLinkRequestSchema = z.object({ readAlerts: z.boolean().default(false) });
export type MailLinkStart = z.infer<typeof mailLinkStartSchema>;

export const mailTestResultSchema = z.object({
  to: z.string(),
  transport: z.enum(mailTransports),
});
export type MailTestResult = z.infer<typeof mailTestResultSchema>;

export const mailUnlinkResultSchema = z.object({
  /** False when Google could not be reached: the token is erased here all the same. */
  revoked: z.boolean(),
});
export type MailUnlinkResult = z.infer<typeof mailUnlinkResultSchema>;

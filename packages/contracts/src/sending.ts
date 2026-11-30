import { z } from 'zod';

// The sending rules and what they say of an application by mail (phase 5 plan, section 5;
// ADR 0024), shown on Settings > Envois and on the application's page.

/** What holds every mail, approved or not. */
export const sendGuards = [
  'stopped',
  'suspended',
  'quota',
  'mailbox',
  'recipient',
  'excluded_company',
  'excluded_keyword',
  'pieces',
] as const;
export type SendGuard = (typeof sendGuards)[number];

/** What keeps a mail from leaving without Mehdi's approval. */
export const sendGates = ['score', 'confidence', 'company_contacted', 'recipient_doubt'] as const;
export type SendGate = (typeof sendGates)[number];

/** Why the pieces may not leave (final check). */
export const pieceProblems = [
  'not_ready',
  'blocked_line',
  'language',
  'title_missing',
  'company_missing',
] as const;

/** How the recipient was found in the offer. */
export const recipientReasons = ['company_domain', 'free_mail', 'other_domain', 'none'] as const;
export type RecipientReasonName = (typeof recipientReasons)[number];

export const sendRulesSchema = z.object({
  automatic: z.boolean(),
  testMode: z.boolean(),
  minScore: z.number().int().min(0).max(100),
  windowDays: z
    .array(z.number().int().min(1).max(7))
    .min(1)
    .max(7)
    .refine((days) => new Set(days).size === days.length, 'each day once'),
  windowStartHour: z.number().int().min(0).max(23),
  windowEndHour: z.number().int().min(1).max(24),
  cancelDelayMinutes: z.number().int().min(0),
  companyIntervalDays: z.number().int().min(0),
  excludedKeywords: z.array(z.string().trim().min(1).max(60)).max(200),
  attachDocx: z.boolean(),
});
export type SendRulesValues = z.infer<typeof sendRulesSchema>;

const range = z.object({ min: z.number(), max: z.number() });

export const sendRulesViewSchema = z.object({
  rules: sendRulesSchema,
  bounds: z.object({
    minScore: range,
    cancelDelayMinutes: range,
    companyIntervalDays: range,
    excludedKeywords: z.number(),
  }),
  weeklyQuota: z.number(),
  /** Real mails since Monday 00:00 in Brussels (specification, section 8). */
  sentThisWeek: z.number(),
  stoppedAt: z.string().nullable(),
  suspendedAt: z.string().nullable(),
});
export type SendRulesView = z.infer<typeof sendRulesViewSchema>;

const finding = <T extends readonly [string, ...string[]]>(names: T) =>
  z.object({ name: z.enum(names), detail: z.string().optional() });

/** What the rules say of an application by mail, now. */
export const applicationSendingSchema = z.object({
  recipient: z.object({
    address: z.string().nullable(),
    reason: z.enum(recipientReasons),
    candidates: z.array(z.string()),
  }),
  guards: z.array(finding(sendGuards)),
  gates: z.array(finding(sendGates)),
  automatic: z.boolean(),
  testMode: z.boolean(),
});
export type ApplicationSending = z.infer<typeof applicationSendingSchema>;

/** Why the queue put a mail back to Mehdi's approval: a rule, the window, or a failed call. */
export const heldReasonNames = [
  ...sendGuards,
  ...sendGates,
  'window',
  'send_failed',
  // Test mode switched off after the approval (review of phase 5, finding 1).
  'test_mode_off',
] as const;
export type HeldReasonName = (typeof heldReasonNames)[number];
export const heldReasonSchema = z.object({
  name: z.enum(heldReasonNames),
  detail: z.string().optional(),
});
export type HeldReason = z.infer<typeof heldReasonSchema>;

/** The summary of the week on the home page (ADR 0025). */
export const weeklySummarySchema = z.object({
  /** Monday 00:00, Brussels time. */
  weekStart: z.string(),
  toDo: z.object({
    toReview: z.number(),
    awaitingApproval: z.number(),
    readyBySite: z.number(),
    toVerify: z.number(),
    followUps: z.number(),
    /** Answers seen in a thread, to confirm (read-only scope). */
    replies: z.number(),
  }),
  scheduled: z.array(
    z.object({
      id: z.uuid(),
      title: z.string(),
      kind: z.enum(['mail', 'follow_up']),
      at: z.string(),
    }),
  ),
  quota: z.object({ sent: z.number(), quota: z.number() }),
  stopped: z.boolean(),
  suspended: z.boolean(),
  week: z.object({
    topOffers: z.number(),
    sent: z.number(),
    replies: z.number(),
    interviews: z.number(),
    offers: z.number(),
  }),
});
export type WeeklySummary = z.infer<typeof weeklySummarySchema>;

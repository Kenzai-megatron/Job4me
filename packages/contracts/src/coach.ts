import { z } from 'zod';

// The Premium coach (phase 6 plan, section 7; ADR 0027): a conversation with Claude Sonnet 5.5,
// which reads what Job4me prepares and proposes actions that only Mehdi can start.

/** The closed list of actions the coach may propose: never a sending. */
export const coachActionKinds = [
  'prepare_dossier',
  'schedule_follow_up',
  'interview_prep',
] as const;
export type CoachActionKind = (typeof coachActionKinds)[number];

export const coachActionSchema = z.object({
  kind: z.enum(coachActionKinds),
  /** The offer of a dossier to prepare. */
  offerId: z.uuid().nullable(),
  /** The application of a follow-up or of an interview. */
  applicationId: z.uuid().nullable(),
  /** The title of the offer or the application, for the button. */
  title: z.string(),
});
export type CoachAction = z.infer<typeof coachActionSchema>;

export const coachMessageStatuses = ['queued', 'running', 'done', 'failed'] as const;

export const coachMessageSchema = z.object({
  id: z.uuid(),
  author: z.enum(['user', 'coach']),
  text: z.string(),
  actions: z.array(coachActionSchema),
  status: z.enum(coachMessageStatuses),
  errorCode: z.string().nullable(),
  createdAt: z.string(),
});
export type CoachMessage = z.infer<typeof coachMessageSchema>;

export const coachViewSchema = z.object({
  /** False: the plan does not include the coach (Basic). */
  allowed: z.boolean(),
  messages: z.array(coachMessageSchema),
  /** A reply is on its way: no new message until it comes. */
  pending: z.boolean(),
  limits: z.object({
    messageChars: z.number().int(),
    messagesPerDay: z.number().int(),
    usedToday: z.number().int(),
  }),
});
export type CoachView = z.infer<typeof coachViewSchema>;

export const coachMessageInputSchema = z
  .object({ text: z.string().trim().min(1).max(10_000) })
  .strict();
export type CoachMessageInput = z.infer<typeof coachMessageInputSchema>;

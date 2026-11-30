import { z } from 'zod';
import { lineCheckSchema } from './documents';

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
  /** The latest strategy note of the week, written on Monday morning. */
  strategy: z.lazy(() => coachDocumentSchema).nullable(),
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

// What the coach writes that may leave Job4me (ADR 0027): interview answers, follow-up drafts.
// Every line cites the facts of the profile it draws on, and is checked like a letter (ADR 0021).

export const coachDocumentKinds = ['interview_prep', 'follow_up_draft', 'strategy_note'] as const;
export type CoachDocumentKind = (typeof coachDocumentKinds)[number];

/** A line of the coach, with the identifiers of its facts and the verdict of the check. */
export const coachLineSchema = z.object({
  text: z.string(),
  facts: z.array(z.string()),
  check: lineCheckSchema,
});
export type CoachLine = z.infer<typeof coachLineSchema>;

export const interviewPrepSchema = z.object({
  type: z.literal('interview_prep'),
  questions: z.array(
    z.object({
      question: z.string(),
      /** The passage of the announcement it comes from, and whether it was found word for word. */
      excerpt: z.string(),
      excerptFound: z.boolean(),
      /** Situation, task, action, result; null when no fact of the profile answers it. */
      answer: z
        .object({
          situation: coachLineSchema,
          task: coachLineSchema,
          action: coachLineSchema,
          result: coachLineSchema,
        })
        .nullable(),
    }),
  ),
  /** Points to check about the employer: questions, never statements. */
  checks: z.array(z.object({ text: z.string(), check: lineCheckSchema })),
});
export type InterviewPrep = z.infer<typeof interviewPrepSchema>;

export const followUpDraftSchema = z.object({
  type: z.literal('follow_up_draft'),
  lines: z.array(coachLineSchema),
});
export type FollowUpDraft = z.infer<typeof followUpDraftSchema>;

export const strategyNoteSchema = z.object({
  type: z.literal('strategy_note'),
  /** What works and what to adjust, each point with the numbers of the code it rests on. */
  findings: z.array(z.object({ text: z.string(), kept: z.boolean() })),
  adjustments: z.array(z.object({ text: z.string(), kept: z.boolean() })),
});
export type StrategyNote = z.infer<typeof strategyNoteSchema>;

export const coachDocumentSchema = z.object({
  id: z.uuid(),
  kind: z.enum(coachDocumentKinds),
  applicationId: z.uuid().nullable(),
  status: z.enum(coachMessageStatuses),
  errorCode: z.string().nullable(),
  content: z
    .discriminatedUnion('type', [interviewPrepSchema, followUpDraftSchema, strategyNoteSchema])
    .nullable(),
  createdAt: z.string(),
});
export type CoachDocument = z.infer<typeof coachDocumentSchema>;

/** The coach's documents of an application, and the follow-up text in use. */
export const applicationCoachSchema = z.object({
  allowed: z.boolean(),
  interview: coachDocumentSchema.nullable(),
  followUp: coachDocumentSchema.nullable(),
  /** The adopted draft, sent in place of the template; null: the template. */
  followUpBody: z.string().nullable(),
});
export type ApplicationCoach = z.infer<typeof applicationCoachSchema>;

export const followUpDraftUseSchema = z.object({ documentId: z.uuid().nullable() }).strict();

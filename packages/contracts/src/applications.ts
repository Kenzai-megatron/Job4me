import { z } from 'zod';
import { dossierStatuses } from './documents';
import { applicationSendingSchema, heldReasonSchema } from './sending';

// The applications (phase 5 plan, sections 3 and 6; ADR 0025): one per offer, from its dossier,
// its statuses those of the specification (section 7), each change kept in its history.

/** The statuses of an application, in the order of its life. */
export const applicationStatuses = [
  'to_review',
  'ready',
  'awaiting_approval',
  'scheduled',
  'sending',
  'to_verify',
  'sent',
  'followed_up',
  'replied',
  'interview',
  'rejected',
  'offer',
  'archived',
] as const;
export type ApplicationStatus = (typeof applicationStatuses)[number];

/** By mail from Mehdi's mailbox (lot 3), or through a site where Mehdi applies by hand. */
export const applicationChannels = ['mail', 'site'] as const;
export type ApplicationChannel = (typeof applicationChannels)[number];

/** The follow-up of an application (ADR 0025): once, never more. */
export const followUpStatuses = [
  'proposed',
  'scheduled',
  'sending',
  'sent',
  'to_verify',
  'declined',
] as const;
export type FollowUpStatus = (typeof followUpStatuses)[number];

/** Mehdi schedules the follow-up, cancels it until it leaves, or declines it. */
export const applicationFollowUpActionSchema = z.object({
  action: z.enum(['schedule', 'cancel', 'decline']),
});

/** Who made a change: Mehdi, a rule, or the sending service. */
export const applicationActors = ['user', 'rule', 'service'] as const;

/**
 * The changes Mehdi makes by hand: a site application marked sent, then what came of it. The
 * sending statuses (approval, scheduled, sending) belong to the send service (lot 3).
 */
export const manualTransitions: Readonly<Record<ApplicationStatus, readonly ApplicationStatus[]>> =
  {
    to_review: ['ready', 'awaiting_approval', 'archived'],
    ready: ['sent', 'archived'],
    awaiting_approval: ['archived'],
    scheduled: [],
    sending: [],
    to_verify: ['sent', 'ready', 'awaiting_approval'],
    sent: ['followed_up', 'replied', 'interview', 'rejected', 'offer', 'archived'],
    followed_up: ['replied', 'interview', 'rejected', 'offer', 'archived'],
    replied: ['interview', 'rejected', 'offer', 'archived'],
    interview: ['rejected', 'offer', 'archived'],
    rejected: ['archived'],
    offer: ['archived'],
    archived: [],
  };

export const applicationEventSchema = z.object({
  fromStatus: z.enum(applicationStatuses).nullable(),
  toStatus: z.enum(applicationStatuses),
  actor: z.enum(applicationActors),
  note: z.string().nullable(),
  at: z.string(),
});
export type ApplicationEvent = z.infer<typeof applicationEventSchema>;

export const applicationSummarySchema = z.object({
  id: z.uuid(),
  offerId: z.uuid().nullable(),
  dossierId: z.uuid().nullable(),
  offerTitle: z.string(),
  offerCompany: z.string().nullable(),
  channel: z.enum(applicationChannels),
  status: z.enum(applicationStatuses),
  /** The announcement's link, to apply on its site (kept when the offer is purged). */
  applyUrl: z.string().nullable(),
  sentAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ApplicationSummary = z.infer<typeof applicationSummarySchema>;

export const applicationListSchema = z.object({ applications: z.array(applicationSummarySchema) });
export type ApplicationList = z.infer<typeof applicationListSchema>;

export const applicationSchema = applicationSummarySchema.extend({
  /** Its dossier's status, null once the dossier is deleted: « dossier prêt » needs a ready one. */
  dossierStatus: z.enum(dossierStatuses).nullable(),
  /** The address a mail goes to, found in the offer by code (ADR 0024). */
  recipient: z.string().nullable(),
  /** What the sending rules say now, for an application by mail; null by the site. */
  sending: applicationSendingSchema.nullable(),
  /** When the mail leaves, cancellable until then (ADR 0024). */
  scheduledAt: z.string().nullable(),
  approvedAt: z.string().nullable(),
  /** Why the queue put it back to approval, and when. */
  heldAt: z.string().nullable(),
  heldReasons: z.array(heldReasonSchema),
  /** Where the mail went: the employer, or Mehdi's own address in test mode. */
  sentTo: z.string().nullable(),
  sentInTestMode: z.boolean(),
  /** When an answer showed in the thread (read-only scope): « réponse reçue » to confirm. */
  replyDetectedAt: z.string().nullable(),
  /** The follow-up (ADR 0025), with the text it would send; null before it is proposed. */
  followUp: z
    .object({
      status: z.enum(followUpStatuses),
      proposedAt: z.string().nullable(),
      scheduledAt: z.string().nullable(),
      sentAt: z.string().nullable(),
      to: z.string().nullable(),
      preview: z.object({ subject: z.string(), text: z.string() }).nullable(),
    })
    .nullable(),
  events: z.array(applicationEventSchema),
  /** The statuses Mehdi may move it to by hand. */
  next: z.array(z.enum(applicationStatuses)),
});
export type Application = z.infer<typeof applicationSchema>;

/** By mail to the address of the offer, or through its site (phase 5 plan, section 5). */
export const applicationChannelChangeSchema = z.object({ channel: z.enum(applicationChannels) });

/** A change of status by hand, with an optional note (« entretien le 3 décembre »). */
export const applicationStatusChangeSchema = z.object({
  status: z.enum(applicationStatuses),
  note: z.string().trim().max(500).nullable().default(null),
});

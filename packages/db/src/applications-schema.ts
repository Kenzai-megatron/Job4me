import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { offers } from './collect-schema';
import { dossiers } from './documents-schema';
import { at, common, ownerPolicy } from './profile-schema';

// Phase 5 applications (plan, sections 3 and 6; ADR 0025): one per dossier, its history apart.
// Every table belongs to one account (user_id and row-level security, ADR 0011).

/** The application of an offer: it keeps the offer's title and employer after its purge. */
export const applications = pgTable(
  'application',
  {
    ...common(),
    offerId: uuid('offer_id').references(() => offers.id, { onDelete: 'set null' }),
    dossierId: uuid('dossier_id').references(() => dossiers.id, { onDelete: 'set null' }),
    offerTitle: text('offer_title').notNull(),
    offerCompany: text('offer_company'),
    channel: text('channel').notNull(),
    status: text('status').notNull(),
    /** The announcement's link, to apply on its site. */
    applyUrl: text('apply_url'),
    /** The address a mail goes to (lot 3): taken from the offer, checked against the employer. */
    recipient: text('recipient'),
    scheduledAt: at('scheduled_at'),
    sentAt: at('sent_at'),
    followedUpAt: at('followed_up_at'),
    gmailMessageId: text('gmail_message_id'),
    gmailThreadId: text('gmail_thread_id'),
    /** When Mehdi approved the mail (lot 3b); null for one the rules scheduled on their own. */
    approvedAt: at('approved_at'),
    /** Why the queue put the mail back to approval, and when (ADR 0024). */
    heldAt: at('held_at'),
    heldReasons: jsonb('held_reasons').$type<{ name: string; detail?: string }[]>(),
    /** Set before the call to the transport: a mail found in this state may have left. */
    sendingAt: at('sending_at'),
    /** Where the mail went: the employer's address, or Mehdi's own in test mode. */
    sentTo: text('sent_to'),
    sentInTestMode: boolean('sent_in_test_mode').notNull().default(false),
    /** The versions of the documents sent (ADR 0024: which versions of which documents). */
    sentVersions: jsonb('sent_versions').$type<{ cv: number; letter: number; mail: number }>(),
    /** The Message-ID header of the mail sent, which a follow-up answers (ADR 0025). */
    messageIdHeader: text('message_id_header'),
    /** The follow-up, once (ADR 0025): proposed, scheduled, on its way, sent, to verify, declined. */
    followUpStatus: text('follow_up_status'),
    followUpProposedAt: at('follow_up_proposed_at'),
    followUpScheduledAt: at('follow_up_scheduled_at'),
    followUpSendingAt: at('follow_up_sending_at'),
    followUpTo: text('follow_up_to'),
    followUpMessageId: text('follow_up_message_id'),
    /** When an answer showed in the thread (read-only scope): « réponse reçue » is proposed. */
    replyDetectedAt: at('reply_detected_at'),
    /** The coach's draft Mehdi adopted, checked: sent in place of the template (ADR 0027). */
    followUpBody: text('follow_up_body'),
  },
  (t) => [
    uniqueIndex('application_dossier_idx').on(t.dossierId),
    index('application_user_status_idx').on(t.userId, t.status),
    check('application_channel_check', sql`${t.channel} in ('mail', 'site')`),
    check(
      'application_status_check',
      sql`${t.status} in ('to_review', 'ready', 'awaiting_approval', 'scheduled', 'sending', 'to_verify', 'sent', 'followed_up', 'replied', 'interview', 'rejected', 'offer', 'archived')`,
    ),
    check('application_offer_title_check', sql`char_length(${t.offerTitle}) between 1 and 300`),
    check(
      'application_follow_up_status_check',
      sql`${t.followUpStatus} is null or ${t.followUpStatus} in ('proposed', 'scheduled', 'sending', 'sent', 'to_verify', 'declined')`,
    ),
    ownerPolicy('application'),
  ],
);

/** Each change of status of an application: written once, never changed (ADR 0025). */
export const applicationEvents = pgTable(
  'application_event',
  {
    ...common(),
    applicationId: uuid('application_id')
      .notNull()
      .references(() => applications.id, { onDelete: 'cascade' }),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actor: text('actor').notNull(),
    note: text('note'),
  },
  (t) => [
    index('application_event_application_idx').on(t.applicationId, t.createdAt),
    check('application_event_actor_check', sql`${t.actor} in ('user', 'rule', 'service')`),
    ownerPolicy('application_event'),
  ],
);

export type ApplicationRow = typeof applications.$inferSelect;

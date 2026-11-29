import { sql } from 'drizzle-orm';
import { check, index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { offers } from './collect-schema';
import { dossiers } from './documents-schema';
import { at, common, ownerPolicy } from './profile-schema';

// Phase 5 applications (plan, sections 3 and 6; ADR 0025): one per dossier, its history apart.
// Every table belongs to one account (user_id and row-level security, ADR 0011).

const STATUSES = `('to_review', 'ready', 'awaiting_approval', 'scheduled', 'sending', 'to_verify', 'sent', 'followed_up', 'replied', 'interview', 'rejected', 'offer', 'archived')`;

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
  },
  (t) => [
    uniqueIndex('application_dossier_idx').on(t.dossierId),
    index('application_user_status_idx').on(t.userId, t.status),
    check('application_channel_check', sql`${t.channel} in ('mail', 'site')`),
    check('application_status_check', sql.raw(`status in ${STATUSES}`)),
    check('application_offer_title_check', sql`char_length(${t.offerTitle}) between 1 and 300`),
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

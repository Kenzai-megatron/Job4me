import { sql } from 'drizzle-orm';
import { check, index, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import { common, ownerPolicy } from './profile-schema';

// The Premium coach (phase 6 plan, section 7; ADR 0027): the conversation of each account under
// row-level security, never logged, erased after the retention of the configuration or at once on
// Mehdi's request.

export interface CoachActionRow {
  kind: 'prepare_dossier' | 'schedule_follow_up' | 'interview_prep';
  offerId: string | null;
  applicationId: string | null;
  title: string;
}

/** A message of Mehdi, or the coach's answer, queued then written by the worker. */
export const coachMessages = pgTable(
  'coach_message',
  {
    ...common(),
    author: text('author').notNull(),
    text: text('text').notNull().default(''),
    /** The actions the coach proposes, each bound to an object of the account. */
    actions: jsonb('actions').$type<CoachActionRow[]>().notNull().default([]),
    status: text('status').notNull().default('done'),
    errorCode: text('error_code'),
  },
  (t) => [
    index('coach_message_user_idx').on(t.userId, t.createdAt),
    check('coach_message_author_check', sql`${t.author} in ('user', 'coach')`),
    check(
      'coach_message_status_check',
      sql`${t.status} in ('queued', 'running', 'done', 'failed')`,
    ),
    ownerPolicy('coach_message'),
  ],
);

export type CoachMessageRow = typeof coachMessages.$inferSelect;

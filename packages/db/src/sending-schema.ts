import { sql } from 'drizzle-orm';
import { boolean, check, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { at, common, ownerPolicy } from './profile-schema';

// Phase 5 sending rules (plan, section 5; ADR 0024): Mehdi's values, one row per account, within
// the bounds of the configuration; without a row, the configuration's defaults apply.

export const sendRules = pgTable(
  'send_rules',
  {
    ...common(),
    /** Decision D4: off, each mail waits for Mehdi's approval. */
    automatic: boolean('automatic').notNull().default(false),
    /** Every mail goes to Mehdi's own address while it is on (default). */
    testMode: boolean('test_mode').notNull().default(true),
    minScore: integer('min_score').notNull(),
    windowDays: integer('window_days').array().notNull(),
    windowStartHour: integer('window_start_hour').notNull(),
    windowEndHour: integer('window_end_hour').notNull(),
    cancelDelayMinutes: integer('cancel_delay_minutes').notNull(),
    companyIntervalDays: integer('company_interval_days').notNull(),
    excludedKeywords: text('excluded_keywords')
      .array()
      .notNull()
      .default(sql`'{}'`),
    attachDocx: boolean('attach_docx').notNull().default(false),
    /** The stop button: nothing leaves while it is set. */
    stoppedAt: at('stopped_at'),
    /** Set by the queue on an anomaly (too many mails in an hour): nothing leaves either. */
    suspendedAt: at('suspended_at'),
  },
  (t) => [
    uniqueIndex('send_rules_user_idx').on(t.userId),
    check('send_rules_min_score_check', sql`${t.minScore} between 0 and 100`),
    check(
      'send_rules_window_check',
      sql`${t.windowStartHour} between 0 and 23 and ${t.windowEndHour} between 1 and 24 and ${t.windowStartHour} < ${t.windowEndHour}`,
    ),
    ownerPolicy('send_rules'),
  ],
);

export type SendRulesRow = typeof sendRules.$inferSelect;

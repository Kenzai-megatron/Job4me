import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { offers } from './collect-schema';
import { at, common, ownerPolicy, targetJobs } from './profile-schema';

// Phase 4 documents (plan, section 3; ADR 0020): master CVs, documents and their versions. Every
// table belongs to one account (user_id and row-level security, ADR 0011). A version is written
// once and never changed: the application may add one, never rewrite or delete one.

/** The master CV of a target job: Mehdi's choices (order, hidden elements, summary). */
export const masterCvs = pgTable(
  'master_cv',
  {
    ...common(),
    targetJobId: uuid('target_job_id')
      .notNull()
      .references(() => targetJobs.id, { onDelete: 'cascade' }),
    template: text('template').notNull().default('classic'),
    language: text('language').notNull().default('fr'),
    /** { order, hidden, summary }: validated by masterCvLayoutSchema. */
    layout: jsonb('layout').$type<Record<string, unknown>>().notNull(),
  },
  (t) => [
    uniqueIndex('master_cv_target_job_idx').on(t.targetJobId),
    index('master_cv_user_idx').on(t.userId),
    check('master_cv_template_check', sql`${t.template} in ('classic', 'modern')`),
    check('master_cv_language_check', sql`${t.language} in ('fr', 'nl', 'en')`),
    ownerPolicy('master_cv'),
  ],
);

/**
 * The dossier of an offer (phase 4 plan, section 5): an adapted CV, a letter and a mail. It keeps
 * the title and employer of its offer: when the offer is purged (ADR 0015), the dossier stays,
 * its offer null.
 */
export const dossiers = pgTable(
  'dossier',
  {
    ...common(),
    offerId: uuid('offer_id').references(() => offers.id, { onDelete: 'set null' }),
    offerTitle: text('offer_title').notNull(),
    offerCompany: text('offer_company'),
    /** The master CV the adapted CV started from. */
    masterCvId: uuid('master_cv_id').references(() => masterCvs.id, { onDelete: 'set null' }),
    language: text('language').notNull().default('fr'),
    /** The language the announcement is written in (decision D3). */
    offerLanguage: text('offer_language').notNull().default('fr'),
    status: text('status').notNull().default('draft'),
    /** What moved up in the adapted CV because the offer asks for it: { facts, skills }. */
    relevance: jsonb('relevance').$type<{ facts: number; skills: number }>().notNull(),
    /** The writing by Claude (ADR 0022): idle, queued, running or failed, with its reason. */
    writingStatus: text('writing_status').notNull().default('idle'),
    writingError: text('writing_error'),
    /** When the writing was asked for, or when it last ended. */
    writingAt: at('writing_at'),
  },
  (t) => [
    uniqueIndex('dossier_offer_idx').on(t.offerId),
    index('dossier_user_idx').on(t.userId),
    check('dossier_language_check', sql`${t.language} in ('fr', 'nl', 'en')`),
    check('dossier_offer_language_check', sql`${t.offerLanguage} in ('fr', 'nl', 'en')`),
    check('dossier_status_check', sql`${t.status} in ('draft', 'ready')`),
    check('dossier_offer_title_check', sql`char_length(${t.offerTitle}) between 1 and 300`),
    check(
      'dossier_writing_status_check',
      sql`${t.writingStatus} in ('idle', 'queued', 'running', 'failed')`,
    ),
    ownerPolicy('dossier'),
  ],
);

/** A CV, a letter or a mail: of a master CV, or of an offer's dossier, never both. */
export const documents = pgTable(
  'document',
  {
    ...common(),
    masterCvId: uuid('master_cv_id').references(() => masterCvs.id, { onDelete: 'cascade' }),
    dossierId: uuid('dossier_id').references(() => dossiers.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    /** The version shown and exported. */
    currentVersion: integer('current_version').notNull().default(1),
  },
  (t) => [
    uniqueIndex('document_master_cv_idx').on(t.masterCvId, t.kind),
    uniqueIndex('document_dossier_idx').on(t.dossierId, t.kind),
    index('document_user_idx').on(t.userId),
    check('document_kind_check', sql`${t.kind} in ('cv', 'letter', 'mail')`),
    check('document_current_version_check', sql`${t.currentVersion} >= 1`),
    check('document_owner_check', sql`(${t.masterCvId} is null) <> (${t.dossierId} is null)`),
    ownerPolicy('document'),
  ],
);

/** One version of a document: its JSON, the only source of its PDF and DOCX. */
export const documentVersions = pgTable(
  'document_version',
  {
    ...common(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    number: integer('number').notNull(),
    origin: text('origin').notNull(),
    /** Validated by documentContentSchema before it is written. */
    content: jsonb('content').$type<Record<string, unknown>>().notNull(),
  },
  (t) => [
    uniqueIndex('document_version_number_idx').on(t.documentId, t.number),
    check('document_version_number_check', sql`${t.number} >= 1`),
    check(
      'document_version_origin_check',
      sql`${t.origin} in ('profile', 'layout', 'manual', 'template', 'claude', 'restored')`,
    ),
    ownerPolicy('document_version'),
  ],
);

export type MasterCvRow = typeof masterCvs.$inferSelect;
export type DossierRow = typeof dossiers.$inferSelect;
export type DocumentRow = typeof documents.$inferSelect;
export type DocumentVersionRow = typeof documentVersions.$inferSelect;

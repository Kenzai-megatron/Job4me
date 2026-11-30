import { sql } from 'drizzle-orm';
import { check, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { at, bytea, common, ownerPolicy } from './profile-schema';

// Phase 5 mailbox (plan, section 3; ADR 0023): the one applications leave from. Row-level
// security keeps it to its account (ADR 0011).

/** The linked mailbox: one per account, its refresh token encrypted, never its access token. */
export const mailAccounts = pgTable(
  'mail_account',
  {
    ...common(),
    provider: text('provider').notNull(),
    address: text('address').notNull(),
    scopes: text('scopes').array().notNull(),
    /** AES-256-GCM with the mail-token key, bound to the account and the column (ADR 0004). */
    refreshTokenCiphertext: bytea('refresh_token_ciphertext').notNull(),
    keyVersion: integer('key_version').notNull().default(1),
    linkedAt: at('linked_at').notNull(),
    lastUsedAt: at('last_used_at'),
    /** Set when Google refused the token (revoked from the Google account): link it again. */
    invalidAt: at('invalid_at'),
  },
  (t) => [
    uniqueIndex('mail_account_user_idx').on(t.userId),
    check('mail_account_provider_check', sql`${t.provider} in ('gmail')`),
    check('mail_account_address_check', sql`char_length(${t.address}) between 3 and 254`),
    ownerPolicy('mail_account'),
  ],
);

export type MailAccountRow = typeof mailAccounts.$inferSelect;

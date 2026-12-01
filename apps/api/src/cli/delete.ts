import { rm } from 'node:fs/promises';
import {
  count,
  type Database,
  eq,
  recordAudit,
  schema,
  type Transaction,
  withUser,
} from '@job4me/db';
import { storagePath } from '@job4me/imports';
import type { GoogleOAuth } from '@job4me/mail';
import type { Keys } from '../context';
import { findUserByEmail } from '../modules/auth/users';
import { refreshTokenOf } from '../modules/mail/account';
import { CliError } from './commands';

// `user:delete` (phase 7 plan, section 6; ADR 0029): the deletion of an account, by a command on
// the home machine only, the root of trust (ADR 0003). No route of the API deletes an account: a
// stolen session cannot erase it. The command shows what goes, asks for the account's address
// typed again, revokes the Gmail grant first, removes the uploaded files, then deletes the account,
// whose rows all go with it by the foreign keys. The audit log keeps its lines, which hold
// identifiers and no personal content, and gains one, without the address.

export interface DeletionPlan {
  userId: string;
  email: string;
  createdAt: Date;
  /** What goes, for the person who confirms. */
  counts: Array<{ label: string; value: number }>;
  mailbox: boolean;
}

async function countOf(
  tx: Transaction,
  table: typeof schema.experiences,
  userId: string,
): Promise<number> {
  const [row] = await tx.select({ value: count() }).from(table).where(eq(table.userId, userId));
  return row?.value ?? 0;
}

/** What deleting the account would erase, shown before asking anything. */
export async function deletionPlan(db: Database, email: string): Promise<DeletionPlan> {
  const user = await findUserByEmail(db, email);
  if (!user) throw new CliError('Aucun compte pour cette adresse.');
  return withUser(db, user.id, async (tx) => {
    const tables: Array<[string, typeof schema.experiences]> = [
      ['expériences', schema.experiences],
      ['faits du profil', schema.facts as unknown as typeof schema.experiences],
      ['mots-clés', schema.searchKeywords as unknown as typeof schema.experiences],
      ['candidatures', schema.applications as unknown as typeof schema.experiences],
      ['documents', schema.documents as unknown as typeof schema.experiences],
      ['messages du coach', schema.coachMessages as unknown as typeof schema.experiences],
      ['fichiers téléversés', schema.uploads as unknown as typeof schema.experiences],
      ['offres collectées', schema.jobOffers as unknown as typeof schema.experiences],
    ];
    const counts = [];
    for (const [label, table] of tables) {
      counts.push({ label, value: await countOf(tx, table, user.id) });
    }
    const [mailbox] = await tx
      .select({ id: schema.mailAccounts.id })
      .from(schema.mailAccounts)
      .where(eq(schema.mailAccounts.userId, user.id));
    return {
      userId: user.id,
      email: user.email,
      createdAt: user.createdAt,
      counts,
      mailbox: Boolean(mailbox),
    };
  });
}

/** True only for the account's address typed again exactly, spaces around it aside. */
export function confirmed(plan: Pick<DeletionPlan, 'email'>, typed: string): boolean {
  return typed.trim() === plan.email;
}

export interface DeletionDeps {
  db: Database;
  keys: Pick<Keys, 'mailToken'>;
  google: Pick<GoogleOAuth, 'revoke'>;
  filesDir: string;
}

/**
 * Deletes the account of the plan once its address was typed again: the Gmail grant revoked at
 * Google first (the account goes even when Google is away), the uploaded files removed, then the
 * account and every row of it.
 */
export async function deleteAccount(
  deps: DeletionDeps,
  plan: DeletionPlan,
  typed: string,
): Promise<{ revoked: boolean; files: number }> {
  if (!confirmed(plan, typed)) throw new CliError("Adresse différente : rien n'a été supprimé.");
  const { userId } = plan;
  const [mailbox] = await withUser(deps.db, userId, (tx) =>
    tx.select().from(schema.mailAccounts).where(eq(schema.mailAccounts.userId, userId)),
  );
  const revoked = mailbox
    ? await deps.google.revoke(refreshTokenOf(deps, mailbox)).catch(() => false)
    : false;
  const uploads = await withUser(deps.db, userId, (tx) =>
    tx
      .select({ key: schema.uploads.storageKey })
      .from(schema.uploads)
      .where(eq(schema.uploads.userId, userId)),
  );
  for (const { key } of uploads) await rm(storagePath(deps.filesDir, key), { force: true });
  await deps.db.transaction(async (tx) => {
    await tx.delete(schema.users).where(eq(schema.users.id, userId));
    await recordAudit(tx, {
      actorType: 'cli',
      actorUserId: userId,
      action: 'account.deleted',
      outcome: 'success',
      targetType: 'user',
      targetId: userId,
      metadata: { mailboxRevoked: revoked, files: uploads.length },
    });
  });
  return { revoked, files: uploads.length };
}

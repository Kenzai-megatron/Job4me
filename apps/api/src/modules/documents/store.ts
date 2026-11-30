import type { Identity } from '@job4me/contracts';
import type { CvProfile, DossierPractical } from '@job4me/documents';
import {
  and,
  eq,
  loadCvProfile,
  loadPractical,
  type MasterCvRow,
  schema,
  type Transaction,
} from '@job4me/db';
import { fileName } from '@job4me/render';
import { loadIdentity } from '@job4me/sending';
import type { AppDeps } from '../../context';

// What the documents read of the account (phase 4 plan, sections 4 and 5; ADR 0020), shared by
// the master CVs and the dossiers. Every query filters on the account and runs under row-level
// security for it (ADR 0011).

/** What a CV may draw on: the profile of the account, the target job it aims at. */
export function cvProfileOf(
  tx: Transaction,
  userId: string,
  targetJobId: string,
): Promise<CvProfile | null> {
  return loadCvProfile(tx, userId, targetJobId);
}

/** The motivations and the availability of the profile document, for the letter. */
export function practicalOf(tx: Transaction, userId: string): Promise<DossierPractical> {
  return loadPractical(tx, userId);
}

export async function masterCvRow(
  tx: Transaction,
  userId: string,
  id: string,
): Promise<MasterCvRow | null> {
  const [row] = await tx
    .select()
    .from(schema.masterCvs)
    .where(and(eq(schema.masterCvs.id, id), eq(schema.masterCvs.userId, userId)));
  return row ?? null;
}

export async function versionOf(
  tx: Transaction,
  userId: string,
  documentId: string,
  number: number,
) {
  const [row] = await tx
    .select()
    .from(schema.documentVersions)
    .where(
      and(
        eq(schema.documentVersions.documentId, documentId),
        eq(schema.documentVersions.userId, userId),
        eq(schema.documentVersions.number, number),
      ),
    );
  return row ?? null;
}

/** The identity, decrypted for the header of an export only: never stored with a document. */
export function identityOf(tx: Transaction, deps: AppDeps, userId: string): Promise<Identity> {
  return loadIdentity(tx, deps.keys.identity, userId);
}

export const MEDIA_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;

/** « CV - Comptable.pdf », with a plain ASCII fallback for the old browsers. */
export function disposition(name: string, format: keyof typeof MEDIA_TYPES): string {
  const file = fileName(name, format);
  const ascii = file
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\x20-\x7e]|"/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(file)}`;
}

/** Today's date in Brussels, YYYY-MM-DD. */
export function brusselsDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(now);
}

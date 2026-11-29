import { type Identity, identitySchema } from '@job4me/contracts';
import type { CvProfile, DossierPractical } from '@job4me/documents';
import { and, asc, eq, type MasterCvRow, schema, type Transaction } from '@job4me/db';
import { aadFor, decrypt } from '@job4me/security';
import type { AppDeps } from '../../context';

// What the documents read of the account (phase 4 plan, sections 4 and 5; ADR 0020), shared by
// the master CVs and the dossiers. Every query filters on the account and runs under row-level
// security for it (ADR 0011).

/** What a CV may draw on: the profile of the account, the target job it aims at. */
export async function cvProfileOf(
  tx: Transaction,
  userId: string,
  targetJobId: string,
): Promise<CvProfile | null> {
  const [targetJob] = await tx
    .select({ id: schema.targetJobs.id, title: schema.targetJobs.title })
    .from(schema.targetJobs)
    .where(and(eq(schema.targetJobs.id, targetJobId), eq(schema.targetJobs.userId, userId)));
  if (!targetJob) return null;
  return {
    targetJob,
    experiences: await tx
      .select({
        id: schema.experiences.id,
        title: schema.experiences.title,
        employer: schema.experiences.employer,
        location: schema.experiences.location,
        startMonth: schema.experiences.startMonth,
        endMonth: schema.experiences.endMonth,
        current: schema.experiences.current,
        description: schema.experiences.description,
      })
      .from(schema.experiences)
      .where(eq(schema.experiences.userId, userId))
      .orderBy(asc(schema.experiences.createdAt), asc(schema.experiences.id)),
    facts: await tx
      .select({
        id: schema.facts.id,
        text: schema.facts.text,
        experienceId: schema.facts.experienceId,
      })
      .from(schema.facts)
      .where(eq(schema.facts.userId, userId))
      .orderBy(asc(schema.facts.createdAt), asc(schema.facts.id)),
    skills: await tx
      .select({
        id: schema.skills.id,
        name: schema.skills.name,
        level: schema.skills.level,
        years: schema.skills.years,
      })
      .from(schema.skills)
      .where(eq(schema.skills.userId, userId))
      .orderBy(asc(schema.skills.createdAt), asc(schema.skills.id)),
    languages: await tx
      .select({
        id: schema.languageLevels.id,
        language: schema.languageLevels.language,
        overall: schema.languageLevels.overall,
      })
      .from(schema.languageLevels)
      .where(eq(schema.languageLevels.userId, userId))
      .orderBy(asc(schema.languageLevels.language)),
    educations: await tx
      .select({
        id: schema.educations.id,
        degree: schema.educations.degree,
        institution: schema.educations.institution,
        year: schema.educations.year,
      })
      .from(schema.educations)
      .where(eq(schema.educations.userId, userId))
      .orderBy(asc(schema.educations.createdAt), asc(schema.educations.id)),
    certifications: await tx
      .select({
        id: schema.certifications.id,
        name: schema.certifications.name,
        issuer: schema.certifications.issuer,
        year: schema.certifications.year,
      })
      .from(schema.certifications)
      .where(eq(schema.certifications.userId, userId))
      .orderBy(asc(schema.certifications.createdAt), asc(schema.certifications.id)),
  };
}

/** The motivations and the availability of the profile document, for the letter. */
export async function practicalOf(tx: Transaction, userId: string): Promise<DossierPractical> {
  const [row] = await tx
    .select({
      motivations: schema.profiles.motivations,
      availableFrom: schema.profiles.availableFrom,
    })
    .from(schema.profiles)
    .where(eq(schema.profiles.userId, userId));
  return { motivations: row?.motivations ?? null, availableFrom: row?.availableFrom ?? null };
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

const NO_IDENTITY: Identity = {
  fullName: null,
  email: null,
  phone: null,
  commune: null,
  drivingLicences: [],
  transport: [],
};

/** The identity, decrypted for the header of an export only: never stored with a document. */
export async function identityOf(
  tx: Transaction,
  deps: AppDeps,
  userId: string,
): Promise<Identity> {
  const [secret] = await tx
    .select({ ciphertext: schema.profileIdentities.ciphertext })
    .from(schema.profileIdentities)
    .where(eq(schema.profileIdentities.userId, userId));
  if (!secret) return NO_IDENTITY;
  return identitySchema.parse(
    JSON.parse(
      decrypt(
        deps.keys.identity,
        secret.ciphertext,
        aadFor('profile_identity', 'ciphertext', userId),
      ).toString('utf8'),
    ),
  );
}

export const MEDIA_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const;

/** « CV - Comptable.pdf », with a plain ASCII fallback for the old browsers. */
export function disposition(name: string, format: keyof typeof MEDIA_TYPES): string {
  const clean = [...name]
    .map((char) => ((char.codePointAt(0) ?? 0) < 32 || '\\/:*?"<>|'.includes(char) ? ' ' : char))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  const file = `${clean || 'document'}.${format}`;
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

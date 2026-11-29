import { and, asc, desc, eq } from 'drizzle-orm';
import type { Transaction } from './client';
import * as schema from './schema';

// What the documents read of an account and how a version is added (phase 4 plan, sections 3
// to 5; ADR 0020), shared by the API and the worker. The caller runs it under row-level security
// for the account (withUser); every query also filters on it.

/** The profile a CV may draw on, aimed at one of the account's target jobs. */
export async function loadCvProfile(tx: Transaction, userId: string, targetJobId: string) {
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
export async function loadPractical(tx: Transaction, userId: string) {
  const [row] = await tx
    .select({
      motivations: schema.profiles.motivations,
      availableFrom: schema.profiles.availableFrom,
    })
    .from(schema.profiles)
    .where(eq(schema.profiles.userId, userId));
  return { motivations: row?.motivations ?? null, availableFrom: row?.availableFrom ?? null };
}

/**
 * Adds a version to a document, already validated by the caller: the document's row is locked,
 * so that two writers never take the same number; the dossier it belongs to, if any, goes back
 * to draft. Returns the new number, or null when the document is not the account's.
 */
export async function appendDocumentVersion(
  tx: Transaction,
  userId: string,
  documentId: string,
  content: Record<string, unknown>,
  origin: string,
): Promise<number | null> {
  const [document] = await tx
    .select({ id: schema.documents.id, dossierId: schema.documents.dossierId })
    .from(schema.documents)
    .where(and(eq(schema.documents.id, documentId), eq(schema.documents.userId, userId)))
    .for('update');
  if (!document) return null;
  const [last] = await tx
    .select({ number: schema.documentVersions.number })
    .from(schema.documentVersions)
    .where(
      and(
        eq(schema.documentVersions.documentId, documentId),
        eq(schema.documentVersions.userId, userId),
      ),
    )
    .orderBy(desc(schema.documentVersions.number))
    .limit(1);
  const number = (last?.number ?? 0) + 1;
  await tx.insert(schema.documentVersions).values({ userId, documentId, number, origin, content });
  await tx
    .update(schema.documents)
    .set({ currentVersion: number, updatedAt: new Date() })
    .where(eq(schema.documents.id, documentId));
  // A dossier marked ready goes back to draft when one of its documents changes.
  if (document.dossierId) {
    await tx
      .update(schema.dossiers)
      .set({ status: 'draft', updatedAt: new Date() })
      .where(and(eq(schema.dossiers.id, document.dossierId), eq(schema.dossiers.userId, userId)));
  }
  return number;
}

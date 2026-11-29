import type { Settings } from '@job4me/config';
import {
  type AiErrorCode,
  type CvContent,
  cvContentSchema,
  type DocumentLanguage,
  type DossierWriteJob,
  letterContentSchema,
  mailContentSchema,
  masterCvLayoutSchema,
} from '@job4me/contracts';
import {
  and,
  appendDocumentVersion,
  asc,
  type Database,
  eq,
  loadCvProfile,
  loadPractical,
  recordAudit,
  schema,
  withUser,
} from '@job4me/db';
import type { Logger } from '@job4me/logger';
import type { AiService } from '../ai/service';
import {
  checkTranslation,
  TRANSLATION_PROMPT,
  TRANSLATION_REVIEW_PROMPT,
  translatedCv,
  translationAnswerSchema,
  translationItems,
  translationReviewMessage,
  translationUserMessage,
} from '../ai/translation';
import {
  applyReview,
  REVIEW_PROMPT,
  type ReviewItem,
  reviewAnswerSchema,
  reviewUserMessage,
  WRITING_PROMPT,
  writingAnswerSchema,
  writingFacts,
  type WritingOffer,
  writingUserMessage,
  writtenDocuments,
} from '../ai/writing';

// The writing of a dossier's letter and mail by Claude (ADR 0022), asked for by Mehdi: one at a
// time per dossier, never retried by the queue (a call is paid for once). Every line Claude
// writes is checked (ADR 0021): the deterministic check, then Claude Haiku. The result is a new
// version of each document; a line that fails stays visible, marked, and blocks its export.

export interface DossierWriteDeps {
  db: Database;
  ai: AiService;
  settings: Settings;
  logger: Logger;
}

const brusselsToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(new Date());

/** What the writing reads of the account: the dossier, its templates, the profile, the offer. */
async function contextOf(deps: DossierWriteDeps, userId: string, dossierId: string) {
  return withUser(deps.db, userId, async (tx) => {
    const [dossier] = await tx
      .select()
      .from(schema.dossiers)
      .where(and(eq(schema.dossiers.id, dossierId), eq(schema.dossiers.userId, userId)));
    if (!dossier) return null;
    const documents = await tx
      .select()
      .from(schema.documents)
      .where(and(eq(schema.documents.dossierId, dossierId), eq(schema.documents.userId, userId)));
    const versionOf = async (kind: string, number: 'first' | 'current') => {
      const document = documents.find((item) => item.kind === kind);
      if (!document) return null;
      const [row] = await tx
        .select({ content: schema.documentVersions.content })
        .from(schema.documentVersions)
        .where(
          and(
            eq(schema.documentVersions.documentId, document.id),
            eq(schema.documentVersions.userId, userId),
            eq(schema.documentVersions.number, number === 'first' ? 1 : document.currentVersion),
          ),
        );
      return row ? { documentId: document.id, content: row.content } : null;
    };
    const cv = await versionOf('cv', 'current');
    const letter = await versionOf('letter', 'first');
    const mail = await versionOf('mail', 'first');
    if (!cv || !letter || !mail) return null;
    const cvContent = cvContentSchema.parse(cv.content);
    const targetJobId = cvContent.title.sources.find((source) => source.kind === 'target_job')?.id;
    const profile = targetJobId ? await loadCvProfile(tx, userId, targetJobId) : null;
    if (!profile) return null;
    let hidden: string[] = [];
    if (dossier.masterCvId) {
      const [master] = await tx
        .select({ layout: schema.masterCvs.layout })
        .from(schema.masterCvs)
        .where(
          and(eq(schema.masterCvs.id, dossier.masterCvId), eq(schema.masterCvs.userId, userId)),
        );
      if (master) hidden = masterCvLayoutSchema.parse(master.layout).hidden;
    }
    // The announcement: its retained posting, while the offer is kept (ADR 0015).
    let posting: { description: string | null; location: string | null } | undefined;
    if (dossier.offerId) {
      const [offer] = await tx
        .select({ retainedId: schema.offers.retainedId })
        .from(schema.offers)
        .where(and(eq(schema.offers.id, dossier.offerId), eq(schema.offers.userId, userId)));
      const postings = await tx
        .select({
          id: schema.jobOffers.id,
          description: schema.jobOffers.description,
          location: schema.jobOffers.location,
        })
        .from(schema.jobOffers)
        .where(
          and(eq(schema.jobOffers.offerId, dossier.offerId), eq(schema.jobOffers.userId, userId)),
        )
        .orderBy(asc(schema.jobOffers.firstSeenAt), asc(schema.jobOffers.id));
      posting = postings.find((item) => item.id === offer?.retainedId) ?? postings[0];
    }
    const offer: WritingOffer = {
      title: dossier.offerTitle,
      company: dossier.offerCompany,
      location: posting?.location ?? null,
      text: posting?.description ?? null,
    };
    return {
      dossier,
      profile,
      practical: await loadPractical(tx, userId),
      hidden: new Set(hidden),
      offer,
      cv: { documentId: cv.documentId, content: cvContent },
      letter: {
        documentId: letter.documentId,
        template: letterContentSchema.parse(letter.content),
      },
      mail: { documentId: mail.documentId, template: mailContentSchema.parse(mail.content) },
    };
  });
}

/** Every line of a CV that a check can block. */
function cvLines(cv: CvContent) {
  return [
    cv.title,
    ...(cv.summary ? [cv.summary] : []),
    ...cv.sections.flatMap((section) =>
      section.entries.flatMap((entry) => [entry.heading, ...entry.lines]),
    ),
  ];
}

/**
 * The CV of the dossier in the letter's language (decision D3), when it is not French and the
 * CV is not in it yet: translated line by line, each line checked, then reviewed by Claude Haiku.
 * Null when there is nothing to translate or the translation failed: the CV stays as it is.
 */
async function translateCv(
  deps: DossierWriteDeps,
  userId: string,
  cv: CvContent,
  language: DocumentLanguage,
): Promise<CvContent | null> {
  if (language === 'fr' || cv.language === language) return null;
  const settings = deps.settings.ai.documents;
  const items = translationItems(cv);
  const result = await deps.ai.run({
    usage: 'document_writing',
    userId,
    model: settings.translation.model,
    maxTokens: settings.translation.maxTokens,
    effort: settings.translation.effort,
    fallbacks: false,
    system: TRANSLATION_PROMPT,
    user: translationUserMessage(items, language),
    schema: translationAnswerSchema(items.map((item) => item.id)),
  });
  if (!result.ok) return null;
  const translations = new Map(result.value.lines.map((line) => [line.id, line.text]));
  const checks = new Map(
    items.map((item) => [
      item.id,
      checkTranslation(item.text, translations.get(item.id) ?? '', language),
    ]),
  );
  // Claude Haiku compares with the original what the deterministic check let through; dates and
  // levels (meta) need no more than their numbers.
  const pairs = items
    .filter((item) => item.place.kind !== 'meta' && checks.get(item.id)?.status === 'ok')
    .map((item, index) => ({ id: `r${index + 1}`, item }));
  if (pairs.length > 0) {
    const review = await deps.ai.run({
      usage: 'document_check',
      userId,
      model: settings.check.model,
      maxTokens: settings.check.maxTokens,
      effort: settings.check.effort,
      fallbacks: false,
      system: TRANSLATION_REVIEW_PROMPT,
      user: translationReviewMessage(
        pairs.map((pair) => ({
          id: pair.id,
          original: pair.item.text,
          translated: translations.get(pair.item.id) ?? '',
        })),
      ),
      schema: reviewAnswerSchema(pairs.map((pair) => pair.id)),
    });
    const verdicts = new Map(
      (review.ok ? review.value.verdicts : []).map((verdict) => [verdict.id, verdict]),
    );
    for (const pair of pairs) {
      const verdict = verdicts.get(pair.id);
      checks.set(
        pair.item.id,
        verdict?.supported
          ? { status: 'ok', reason: null, detail: null }
          : { status: 'blocked', reason: 'review', detail: verdict?.reason?.slice(0, 200) ?? null },
      );
    }
  }
  return cvContentSchema.parse(translatedCv(cv, items, translations, checks, language));
}

export async function writeDossier(deps: DossierWriteDeps, job: DossierWriteJob): Promise<void> {
  const { userId, dossierId } = job;
  const language = job.language ?? 'fr';
  const dossiers = schema.dossiers;
  const [started] = await withUser(deps.db, userId, (tx) =>
    tx
      .update(dossiers)
      .set({ writingStatus: 'running', writingAt: new Date() })
      .where(
        and(
          eq(dossiers.id, dossierId),
          eq(dossiers.userId, userId),
          eq(dossiers.writingStatus, 'queued'),
        ),
      )
      .returning({ id: dossiers.id }),
  );
  if (!started) return;
  const fail = (error: AiErrorCode) =>
    withUser(deps.db, userId, (tx) =>
      tx
        .update(dossiers)
        .set({ writingStatus: 'failed', writingError: error, writingAt: new Date() })
        .where(and(eq(dossiers.id, dossierId), eq(dossiers.userId, userId))),
    );

  try {
    const context = await contextOf(deps, userId, dossierId);
    if (!context) {
      await fail('ai_failed');
      return;
    }
    const settings = deps.settings.ai.documents;
    const facts = writingFacts({
      profile: context.profile,
      practical: context.practical,
      hidden: context.hidden,
      offer: context.offer,
      today: brusselsToday(),
    });
    const written = await deps.ai.run({
      usage: 'document_writing',
      userId,
      model: settings.writing.model,
      maxTokens: settings.writing.maxTokens,
      effort: settings.writing.effort,
      fallbacks: settings.writing.fallbacks,
      system: WRITING_PROMPT,
      user: writingUserMessage(facts, context.offer, settings.writing.offerChars, language),
      schema: writingAnswerSchema,
    });
    if (!written.ok) {
      await fail(written.error);
      return;
    }
    const documents = writtenDocuments(
      written.value,
      facts,
      context.offer,
      { letter: context.letter.template, mail: context.mail.template },
      language,
    );

    // Claude Haiku reviews the lines the deterministic check let through. The keys of the
    // letter's lines (line:1-1…) and of the mail's (line:0-1…) never meet: one map serves both.
    const citedBy = new Map<string, string[]>();
    for (const [index, paragraph] of written.value.letter.paragraphs.entries()) {
      for (const [line, sentence] of paragraph.sentences.entries()) {
        citedBy.set(`line:${index + 1}-${line + 1}`, sentence.facts);
      }
    }
    for (const [line, sentence] of written.value.mail.sentences.entries()) {
      citedBy.set(`line:0-${line + 1}`, sentence.facts);
    }
    const toReview = [
      ...documents.letter.paragraphs.flatMap((paragraph) => paragraph.lines),
      ...documents.mail.lines,
    ].filter((line) => line.origin === 'claude' && line.check?.status === 'ok');
    const reviewIds = new Map(toReview.map((line, index) => [line.key, `r${index + 1}`]));
    const items: ReviewItem[] = toReview.map((line) => ({
      id: reviewIds.get(line.key)!,
      text: line.text,
      facts: citedBy.get(line.key) ?? [],
    }));
    let review = null;
    if (items.length > 0) {
      const byId = new Map(facts.map((fact) => [fact.id, fact]));
      const result = await deps.ai.run({
        usage: 'document_check',
        userId,
        model: settings.check.model,
        maxTokens: settings.check.maxTokens,
        effort: settings.check.effort,
        fallbacks: false,
        system: REVIEW_PROMPT,
        user: reviewUserMessage(items, byId),
        schema: reviewAnswerSchema(items.map((item) => item.id)),
      });
      review = result.ok ? result.value : null;
    }
    const letter = letterContentSchema.parse({
      ...documents.letter,
      paragraphs: documents.letter.paragraphs.map((paragraph) => ({
        ...paragraph,
        lines: applyReview(paragraph.lines, reviewIds, review),
      })),
    });
    const mail = mailContentSchema.parse({
      ...documents.mail,
      lines: applyReview(documents.mail.lines, reviewIds, review),
    });
    const cv = await translateCv(deps, userId, context.cv.content, language);
    const lines = [
      ...letter.paragraphs.flatMap((paragraph) => paragraph.lines),
      ...mail.lines,
      ...(cv ? cvLines(cv) : []),
    ];
    const blockedCount = lines.filter((line) => line.check?.status === 'blocked').length;

    await withUser(deps.db, userId, async (tx) => {
      await appendDocumentVersion(tx, userId, context.letter.documentId, letter, 'claude');
      await appendDocumentVersion(tx, userId, context.mail.documentId, mail, 'claude');
      if (cv) {
        await appendDocumentVersion(tx, userId, context.cv.documentId, cv, 'claude');
      }
      await tx
        .update(dossiers)
        .set({
          writingStatus: 'idle',
          writingError: null,
          writingAt: new Date(),
          updatedAt: new Date(),
          language,
        })
        .where(and(eq(dossiers.id, dossierId), eq(dossiers.userId, userId)));
      await recordAudit(tx, {
        actorType: 'system',
        actorUserId: userId,
        action: 'dossier.written',
        outcome: 'success',
        targetType: 'dossier',
        targetId: dossierId,
        metadata: { lines: lines.length, blocked: blockedCount, reviewed: review !== null },
      });
    });
    deps.logger.info({ dossierId, blocked: blockedCount }, 'dossier written');
  } catch (error) {
    deps.logger.error({ err: error, dossierId }, 'dossier writing failed');
    await fail('ai_failed');
  }
}

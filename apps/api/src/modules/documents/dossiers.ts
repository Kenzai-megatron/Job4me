import {
  cvContentSchema,
  documentContentSchema,
  type DocumentTemplate,
  type Dossier,
  dossierCreateSchema,
  dossierListQuerySchema,
  dossierListSchema,
  dossierSchema,
  dossierSummarySchema,
  dossierWriteSchema,
  masterCvLayoutSchema,
  type Offer,
  profileIdParamsSchema,
  QUEUES,
} from '@job4me/contracts';
import {
  adaptLayout,
  buildLetter,
  buildMail,
  buildMasterCv,
  detectLanguage,
  EMPTY_LAYOUT,
} from '@job4me/documents';
import {
  and,
  asc,
  desc,
  type DossierRow,
  eq,
  type MasterCvRow,
  recordAudit,
  schema,
  type Transaction,
  withUser,
} from '@job4me/db';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import {
  brusselsDate,
  cvProfileOf,
  identityOf,
  masterCvRow,
  practicalOf,
  versionOf,
} from './store';
import { countPages, headerOf, renderCvPdf } from '@job4me/render';
import { consume } from '@job4me/plans';
import type { AppDeps } from '../../context';
import { HttpError } from '../../errors';
import { clock } from '../auth/clock';
import { requireSession } from '../auth/guards';
import { loadOffers } from '../collect/offers';

// The dossier of an offer without AI (phase 4 plan, section 5; ADR 0020): « Préparer le
// dossier » builds the CV adapted to the offer (order only), the letter and the mail from their
// templates, each a document with its first version. One dossier per offer; it keeps the offer's
// title and employer, and outlives the offer's purge. Every query filters on the signed-in
// account and runs under row-level security for it (ADR 0011).

const KINDS = ['cv', 'letter', 'mail'] as const;

function summaryOf(row: DossierRow) {
  return dossierSummarySchema.parse({
    id: row.id,
    offerId: row.offerId,
    offerTitle: row.offerTitle,
    offerCompany: row.offerCompany,
    status: row.status,
    language: row.language,
    offerLanguage: row.offerLanguage,
    writing: {
      status: row.writingStatus,
      error: row.writingError,
      at: row.writingAt?.toISOString() ?? null,
    },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

export async function dossierRow(tx: Transaction, userId: string, id: string) {
  const [row] = await tx
    .select()
    .from(schema.dossiers)
    .where(and(eq(schema.dossiers.id, id), eq(schema.dossiers.userId, userId)));
  return row ?? null;
}

async function dossierOfOffer(tx: Transaction, userId: string, offerId: string) {
  const [row] = await tx
    .select()
    .from(schema.dossiers)
    .where(and(eq(schema.dossiers.offerId, offerId), eq(schema.dossiers.userId, userId)));
  return row ?? null;
}

/** The dossier with the current version of its three documents. */
export async function loadDossier(
  tx: Transaction,
  userId: string,
  row: DossierRow,
): Promise<Dossier> {
  const documents = await tx
    .select()
    .from(schema.documents)
    .where(and(eq(schema.documents.dossierId, row.id), eq(schema.documents.userId, userId)));
  const part = async (kind: (typeof KINDS)[number]) => {
    const document = documents.find((item) => item.kind === kind);
    if (!document) throw new HttpError(404, 'not_found');
    const version = await versionOf(tx, userId, document.id, document.currentVersion);
    if (!version) throw new HttpError(404, 'not_found');
    return {
      documentId: document.id,
      version: {
        number: version.number,
        origin: version.origin,
        createdAt: version.createdAt.toISOString(),
      },
      content: version.content,
    };
  };
  const cv = await part('cv');
  return dossierSchema.parse({
    ...summaryOf(row),
    masterCvId: row.masterCvId,
    targetJob: cvContentSchema.parse(cv.content).title.text,
    relevance: row.relevance,
    cv,
    letter: await part('letter'),
    mail: await part('mail'),
  });
}

/**
 * Where the dossier starts: the master CV asked for; else the target job the score recognised in
 * the offer's title, with its master CV if there is one; else the first master CV; else the
 * first target job, without a master CV.
 */
async function startingPoint(
  tx: Transaction,
  userId: string,
  offer: Offer,
  asked: string | undefined,
): Promise<{ masterCv: MasterCvRow | null; targetJobId: string | null }> {
  if (asked) {
    const row = await masterCvRow(tx, userId, asked);
    if (!row) throw new HttpError(404, 'not_found');
    return { masterCv: row, targetJobId: row.targetJobId };
  }
  const jobs = await tx
    .select({ id: schema.targetJobs.id, title: schema.targetJobs.title })
    .from(schema.targetJobs)
    .where(eq(schema.targetJobs.userId, userId))
    .orderBy(asc(schema.targetJobs.createdAt), asc(schema.targetJobs.id));
  const cvs = await tx
    .select()
    .from(schema.masterCvs)
    .where(eq(schema.masterCvs.userId, userId))
    .orderBy(asc(schema.masterCvs.createdAt), asc(schema.masterCvs.id));
  const factor = offer.score?.factors.find((item) => item.kind === 'title');
  const match =
    factor?.kind === 'title' && factor.strength === 'target' ? factor.match?.toLowerCase() : null;
  const recognised = match ? jobs.find((job) => job.title.toLowerCase() === match) : undefined;
  if (recognised) {
    return {
      masterCv: cvs.find((cv) => cv.targetJobId === recognised.id) ?? null,
      targetJobId: recognised.id,
    };
  }
  const [first] = cvs;
  if (first) return { masterCv: first, targetJobId: first.targetJobId };
  return { masterCv: null, targetJobId: jobs[0]?.id ?? null };
}

export function dossierRoutes(deps: AppDeps): FastifyPluginAsyncZod {
  return async (app) => {
    app.post(
      '/api/offers/:id/dossier',
      {
        schema: {
          params: profileIdParamsSchema,
          body: dossierCreateSchema,
          response: { 200: dossierSchema },
        },
      },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, async (tx) => {
          const [offer] = await loadOffers(
            tx,
            userId,
            [request.params.id],
            deps.config.settings.scoring.alert.threshold,
          );
          if (!offer) throw new HttpError(404, 'not_found');
          const existing = await dossierOfOffer(tx, userId, offer.id);
          if (existing) return loadDossier(tx, userId, existing);
          // An offer of 80 or more over the week's quota of proposals waits for its turn (ADR
          // 0026): its dossier is prepared once it is proposed.
          if (offer.proposal === 'waiting') throw new HttpError(409, 'offer_waiting');
          // One complete dossier per offer counts once in the week's quota (decision D1 of phase
          // 6, ADR 0026); a failure below rolls the unit back with the transaction.
          const unit = await consume(
            tx,
            deps.config.settings,
            userId,
            'dossier',
            offer.id,
            clock(deps)(),
          );
          if (!unit.ok) throw new HttpError(409, 'quota_reached');
          const { masterCv, targetJobId } = await startingPoint(
            tx,
            userId,
            offer,
            request.body.masterCvId,
          );
          if (!targetJobId) throw new HttpError(400, 'dossier_needs_target_job');
          const profile = await cvProfileOf(tx, userId, targetJobId);
          if (!profile) throw new HttpError(404, 'not_found');
          const layout = masterCv ? masterCvLayoutSchema.parse(masterCv.layout) : EMPTY_LAYOUT;
          const template = (masterCv?.template ?? 'classic') as DocumentTemplate;
          const adapted = adaptLayout(
            profile,
            layout,
            [offer.title, offer.description ?? ''].join('\n'),
          );
          const cv = buildMasterCv(profile, adapted.layout, { language: 'fr', template });
          // Collected titles and employers have no length of their own: the documents' lines do.
          const offerTitle = offer.title.trim().slice(0, 300) || '—';
          const offerCompany = offer.company?.trim().slice(0, 200) || null;
          const input = {
            profile,
            practical: await practicalOf(tx, userId),
            offer: { title: offerTitle, company: offerCompany },
            cv,
            adapted,
            today: brusselsDate(),
          };
          const contents = { cv, letter: buildLetter(input), mail: buildMail(input) };
          const [row] = await tx
            .insert(schema.dossiers)
            .values({
              userId,
              offerId: offer.id,
              offerTitle,
              offerCompany,
              masterCvId: masterCv?.id ?? null,
              language: 'fr',
              offerLanguage: detectLanguage([offer.title, offer.description ?? ''].join('\n')),
              status: 'draft',
              relevance: { facts: adapted.facts.length, skills: adapted.skills.length },
            })
            .onConflictDoNothing({ target: schema.dossiers.offerId })
            .returning();
          if (!row) {
            // Prepared at the same moment by another request: that one stands.
            const other = await dossierOfOffer(tx, userId, offer.id);
            if (!other) throw new HttpError(404, 'not_found');
            return loadDossier(tx, userId, other);
          }
          for (const kind of KINDS) {
            const [document] = await tx
              .insert(schema.documents)
              .values({ userId, dossierId: row.id, kind, currentVersion: 1 })
              .returning();
            await tx.insert(schema.documentVersions).values({
              userId,
              documentId: document!.id,
              number: 1,
              origin: kind === 'cv' ? 'profile' : 'template',
              content: documentContentSchema.parse(contents[kind]) as Record<string, unknown>,
            });
          }
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'dossier.created',
            outcome: 'success',
            targetType: 'dossier',
            targetId: row.id,
            requestId: request.id,
            metadata: {},
          });
          return loadDossier(tx, userId, row);
        });
      },
    );

    // The letter and the mail written by Claude (ADR 0022), on demand: one writing at a time per
    // dossier; a pending one is returned instead of a second call. The worker checks every line.
    app.post(
      '/api/dossiers/:id/write',
      {
        config: {
          rateLimit: {
            max: deps.config.settings.ai.documents.writing.requestsPerHour,
            timeWindow: '1 hour',
          },
        },
        schema: {
          params: profileIdParamsSchema,
          body: dossierWriteSchema,
          response: { 200: dossierSchema },
        },
      },
      async (request) => {
        const { userId } = requireSession(request);
        if (!deps.queue) throw new HttpError(503, 'internal_error');
        const queue = deps.queue;
        const staleAfter = deps.config.settings.ai.documents.writing.staleAfterMs;
        const { dossier, queued } = await withUser(deps.db, userId, async (tx) => {
          const row = await dossierRow(tx, userId, request.params.id);
          if (!row) throw new HttpError(404, 'not_found');
          const pending =
            (row.writingStatus === 'queued' || row.writingStatus === 'running') &&
            row.writingAt !== null &&
            row.writingAt.getTime() > Date.now() - staleAfter;
          if (pending) return { dossier: await loadDossier(tx, userId, row), queued: false };
          const [updated] = await tx
            .update(schema.dossiers)
            .set({ writingStatus: 'queued', writingError: null, writingAt: new Date() })
            .where(and(eq(schema.dossiers.id, row.id), eq(schema.dossiers.userId, userId)))
            .returning();
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'dossier.writing_requested',
            outcome: 'success',
            targetType: 'dossier',
            targetId: row.id,
            requestId: request.id,
            metadata: {},
          });
          return { dossier: await loadDossier(tx, userId, updated!), queued: true };
        });
        if (queued) {
          const language = request.body.language ?? dossier.offerLanguage;
          await queue.send(QUEUES.dossierWrite, { userId, dossierId: dossier.id, language });
        }
        return dossier;
      },
    );

    // « Marquer prêt » (phase 4 plan, section 6): never while a line stays blocked, nor with a CV
    // of more than two pages. Any new version takes the dossier back to draft.
    app.post(
      '/api/dossiers/:id/ready',
      {
        // It renders the CV to count its pages, like an export: the same limit (security review
        // of phase 4, finding 1).
        config: {
          rateLimit: {
            max: deps.config.settings.documents.exportsPerMinute,
            timeWindow: '1 minute',
          },
        },
        schema: { params: profileIdParamsSchema, response: { 200: dossierSchema } },
      },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, async (tx) => {
          const row = await dossierRow(tx, userId, request.params.id);
          if (!row) throw new HttpError(404, 'not_found');
          const dossier = await loadDossier(tx, userId, row);
          const cv = dossier.cv.content;
          const lines = [
            cv.title,
            ...(cv.summary ? [cv.summary] : []),
            ...cv.sections.flatMap((section) =>
              section.entries.flatMap((entry) => [entry.heading, ...entry.lines]),
            ),
            dossier.letter.content.subject,
            ...(dossier.letter.content.recipient ? [dossier.letter.content.recipient] : []),
            ...dossier.letter.content.paragraphs.flatMap((paragraph) => paragraph.lines),
            dossier.mail.content.subject,
            ...dossier.mail.content.lines,
          ];
          if (lines.some((line) => line.check?.status === 'blocked')) {
            throw new HttpError(409, 'dossier_blocked');
          }
          const identity = await identityOf(tx, deps, userId);
          const pdf = await renderCvPdf(
            cv,
            headerOf(identity, { licences: cv.header.licences, language: cv.language }),
          );
          if (countPages(pdf) > 2) throw new HttpError(409, 'cv_too_long');
          const [updated] = await tx
            .update(schema.dossiers)
            .set({ status: 'ready', updatedAt: new Date() })
            .where(and(eq(schema.dossiers.id, row.id), eq(schema.dossiers.userId, userId)))
            .returning();
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'dossier.ready',
            outcome: 'success',
            targetType: 'dossier',
            targetId: row.id,
            requestId: request.id,
            metadata: {},
          });
          return loadDossier(tx, userId, updated!);
        });
      },
    );

    app.post(
      '/api/dossiers/:id/draft',
      { schema: { params: profileIdParamsSchema, response: { 200: dossierSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, async (tx) => {
          const row = await dossierRow(tx, userId, request.params.id);
          if (!row) throw new HttpError(404, 'not_found');
          const [updated] = await tx
            .update(schema.dossiers)
            .set({ status: 'draft', updatedAt: new Date() })
            .where(and(eq(schema.dossiers.id, row.id), eq(schema.dossiers.userId, userId)))
            .returning();
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'dossier.draft',
            outcome: 'success',
            targetType: 'dossier',
            targetId: row.id,
            requestId: request.id,
            metadata: {},
          });
          return loadDossier(tx, userId, updated!);
        });
      },
    );

    app.get(
      '/api/dossiers',
      { schema: { querystring: dossierListQuerySchema, response: { 200: dossierListSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        const { offerId } = request.query;
        return withUser(deps.db, userId, async (tx) => {
          const rows = await tx
            .select()
            .from(schema.dossiers)
            .where(
              and(
                eq(schema.dossiers.userId, userId),
                ...(offerId ? [eq(schema.dossiers.offerId, offerId)] : []),
              ),
            )
            .orderBy(desc(schema.dossiers.updatedAt), desc(schema.dossiers.id))
            .limit(200);
          return { dossiers: rows.map(summaryOf) };
        });
      },
    );

    app.get(
      '/api/dossiers/:id',
      { schema: { params: profileIdParamsSchema, response: { 200: dossierSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, async (tx) => {
          const row = await dossierRow(tx, userId, request.params.id);
          if (!row) throw new HttpError(404, 'not_found');
          return loadDossier(tx, userId, row);
        });
      },
    );
  };
}

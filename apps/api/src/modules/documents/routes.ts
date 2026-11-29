import {
  type CvContent,
  cvContentSchema,
  type DocumentContent,
  documentContentSchema,
  type DocumentLine,
  documentLineEditSchema,
  documentRestoreSchema,
  documentExportQuerySchema,
  documentVersionParamsSchema,
  documentVersionSchema,
  documentVersionsResponseSchema,
  type MasterCv,
  masterCvCreateSchema,
  type MasterCvLayout,
  masterCvLayoutSchema,
  masterCvListSchema,
  masterCvSchema,
  masterCvUpdateSchema,
  profileIdParamsSchema,
  type VersionOrigin,
} from '@job4me/contracts';
import { buildMasterCv, cvElements, EMPTY_LAYOUT } from '@job4me/documents';
import {
  and,
  appendDocumentVersion,
  asc,
  desc,
  eq,
  type MasterCvRow,
  recordAudit,
  schema,
  type Transaction,
  withUser,
} from '@job4me/db';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { isDeepStrictEqual } from 'node:util';
import { renderCvDocx } from './render/docx';
import { headerOf, letterDate } from './render/header';
import { renderLetterDocx } from './render/letter-docx';
import { renderLetterPdf } from './render/letter-pdf';
import { renderCvPdf } from './render/pdf';
import { cvProfileOf, disposition, identityOf, masterCvRow, MEDIA_TYPES, versionOf } from './store';
import type { AppDeps } from '../../context';
import { HttpError } from '../../errors';
import { requireSession } from '../auth/guards';

// Documents (phase 4 plan, sections 4, 7 and 9; ADR 0020). A master CV per target job, built
// from the profile without AI; Mehdi orders and hides its elements. Each change that alters the
// CV adds a version; a version is never rewritten. Every query filters on the signed-in account
// and runs under row-level security for it (ADR 0011).

async function cvDocumentOf(tx: Transaction, userId: string, masterCvId: string, lock = false) {
  const query = tx
    .select()
    .from(schema.documents)
    .where(
      and(
        eq(schema.documents.masterCvId, masterCvId),
        eq(schema.documents.userId, userId),
        eq(schema.documents.kind, 'cv'),
      ),
    );
  const [row] = lock ? await query.for('update') : await query;
  return row ?? null;
}

/**
 * Adds a version when the content differs from the current one: the document's row is locked, so
 * that two saves never take the same number. Returns whether a version was added.
 */
async function addVersion(
  tx: Transaction,
  userId: string,
  documentId: string,
  content: CvContent,
  origin: VersionOrigin,
): Promise<boolean> {
  const [document] = await tx
    .select()
    .from(schema.documents)
    .where(and(eq(schema.documents.id, documentId), eq(schema.documents.userId, userId)))
    .for('update');
  if (!document) throw new HttpError(404, 'not_found');
  const current = await versionOf(tx, userId, documentId, document.currentVersion);
  if (current && isDeepStrictEqual(current.content, content)) return false;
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
  await tx.insert(schema.documentVersions).values({
    userId,
    documentId,
    number,
    origin,
    content: documentContentSchema.parse(content) as Record<string, unknown>,
  });
  await tx
    .update(schema.documents)
    .set({ currentVersion: number, updatedAt: new Date() })
    .where(eq(schema.documents.id, documentId));
  return true;
}

/** The master CV as the editor shows it: its current version, whether the profile moved on. */
async function loadMasterCv(tx: Transaction, userId: string, row: MasterCvRow): Promise<MasterCv> {
  const profile = await cvProfileOf(tx, userId, row.targetJobId);
  const document = await cvDocumentOf(tx, userId, row.id);
  if (!profile || !document) throw new HttpError(404, 'not_found');
  const version = await versionOf(tx, userId, document.id, document.currentVersion);
  if (!version) throw new HttpError(404, 'not_found');
  const layout = masterCvLayoutSchema.parse(row.layout);
  const options = {
    language: row.language as MasterCv['language'],
    template: row.template as MasterCv['template'],
  };
  const built = buildMasterCv(profile, layout, options);
  return masterCvSchema.parse({
    id: row.id,
    targetJobId: row.targetJobId,
    targetJob: profile.targetJob.title,
    template: row.template,
    language: row.language,
    layout,
    documentId: document.id,
    version: {
      number: version.number,
      origin: version.origin,
      createdAt: version.createdAt.toISOString(),
    },
    content: cvContentSchema.parse(version.content),
    stale: !isDeepStrictEqual(version.content, built),
    elements: cvElements(profile, layout, options.language),
  });
}

export function documentRoutes(deps: AppDeps): FastifyPluginAsyncZod {
  const audit = (
    tx: Transaction,
    userId: string,
    requestId: string,
    action: string,
    targetId: string,
  ) =>
    recordAudit(tx, {
      actorType: 'user',
      actorUserId: userId,
      action,
      outcome: 'success',
      targetType: 'master_cv',
      targetId,
      requestId,
      metadata: {},
    });

  return async (app) => {
    app.get(
      '/api/master-cvs',
      { schema: { response: { 200: masterCvListSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, async (tx) => {
          const rows = await tx
            .select({
              targetJobId: schema.targetJobs.id,
              targetJob: schema.targetJobs.title,
              id: schema.masterCvs.id,
              version: schema.documents.currentVersion,
              updatedAt: schema.documents.updatedAt,
            })
            .from(schema.targetJobs)
            .leftJoin(schema.masterCvs, eq(schema.masterCvs.targetJobId, schema.targetJobs.id))
            .leftJoin(
              schema.documents,
              and(
                eq(schema.documents.masterCvId, schema.masterCvs.id),
                eq(schema.documents.kind, 'cv'),
              ),
            )
            .where(eq(schema.targetJobs.userId, userId))
            .orderBy(asc(schema.targetJobs.position), asc(schema.targetJobs.id));
          return {
            masterCvs: rows.map((row) => ({
              ...row,
              updatedAt: row.updatedAt?.toISOString() ?? null,
            })),
          };
        });
      },
    );

    // Created for one target job of the account, from its profile; asked twice, the same one.
    app.post(
      '/api/master-cvs',
      { schema: { body: masterCvCreateSchema, response: { 200: masterCvSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        const { targetJobId } = request.body;
        return withUser(deps.db, userId, async (tx) => {
          const profile = await cvProfileOf(tx, userId, targetJobId);
          if (!profile) throw new HttpError(404, 'not_found');
          const [existing] = await tx
            .select()
            .from(schema.masterCvs)
            .where(
              and(
                eq(schema.masterCvs.targetJobId, targetJobId),
                eq(schema.masterCvs.userId, userId),
              ),
            );
          if (existing) return loadMasterCv(tx, userId, existing);
          const [row] = await tx
            .insert(schema.masterCvs)
            .values({ userId, targetJobId, layout: EMPTY_LAYOUT })
            .returning();
          const [document] = await tx
            .insert(schema.documents)
            .values({ userId, masterCvId: row!.id, kind: 'cv', currentVersion: 1 })
            .returning();
          const content = buildMasterCv(profile, EMPTY_LAYOUT, {
            language: 'fr',
            template: 'classic',
          });
          await tx.insert(schema.documentVersions).values({
            userId,
            documentId: document!.id,
            number: 1,
            origin: 'profile',
            content: documentContentSchema.parse(content) as Record<string, unknown>,
          });
          await audit(tx, userId, request.id, 'master_cv.created', row!.id);
          return loadMasterCv(tx, userId, row!);
        });
      },
    );

    app.get(
      '/api/master-cvs/:id',
      { schema: { params: profileIdParamsSchema, response: { 200: masterCvSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, async (tx) => {
          const row = await masterCvRow(tx, userId, request.params.id);
          if (!row) throw new HttpError(404, 'not_found');
          return loadMasterCv(tx, userId, row);
        });
      },
    );

    // Mehdi's choices: the order, the elements left out, the summary, the template.
    app.put(
      '/api/master-cvs/:id',
      {
        schema: {
          params: profileIdParamsSchema,
          body: masterCvUpdateSchema,
          response: { 200: masterCvSchema },
        },
      },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, async (tx) => {
          const row = await masterCvRow(tx, userId, request.params.id);
          if (!row) throw new HttpError(404, 'not_found');
          const layout: MasterCvLayout = request.body.layout;
          const [updated] = await tx
            .update(schema.masterCvs)
            .set({ layout, template: request.body.template, updatedAt: new Date() })
            .where(and(eq(schema.masterCvs.id, row.id), eq(schema.masterCvs.userId, userId)))
            .returning();
          const profile = await cvProfileOf(tx, userId, row.targetJobId);
          const document = await cvDocumentOf(tx, userId, row.id, true);
          if (!profile || !document || !updated) throw new HttpError(404, 'not_found');
          const content = buildMasterCv(profile, layout, {
            language: updated.language as MasterCv['language'],
            template: request.body.template,
          });
          if (await addVersion(tx, userId, document.id, content, 'layout')) {
            await audit(tx, userId, request.id, 'master_cv.updated', row.id);
          }
          return loadMasterCv(tx, userId, updated);
        });
      },
    );

    // The profile moved on (a new achievement, a new skill): the CV follows it.
    app.post(
      '/api/master-cvs/:id/refresh',
      { schema: { params: profileIdParamsSchema, response: { 200: masterCvSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, async (tx) => {
          const row = await masterCvRow(tx, userId, request.params.id);
          if (!row) throw new HttpError(404, 'not_found');
          const profile = await cvProfileOf(tx, userId, row.targetJobId);
          const document = await cvDocumentOf(tx, userId, row.id, true);
          if (!profile || !document) throw new HttpError(404, 'not_found');
          const content = buildMasterCv(profile, masterCvLayoutSchema.parse(row.layout), {
            language: row.language as MasterCv['language'],
            template: row.template as MasterCv['template'],
          });
          if (await addVersion(tx, userId, document.id, content, 'profile')) {
            await audit(tx, userId, request.id, 'master_cv.refreshed', row.id);
          }
          return loadMasterCv(tx, userId, row);
        });
      },
    );

    app.get(
      '/api/documents/:id/versions',
      {
        schema: {
          params: profileIdParamsSchema,
          response: { 200: documentVersionsResponseSchema },
        },
      },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, async (tx) => {
          const [document] = await tx
            .select()
            .from(schema.documents)
            .where(
              and(eq(schema.documents.id, request.params.id), eq(schema.documents.userId, userId)),
            );
          if (!document) throw new HttpError(404, 'not_found');
          const versions = await tx
            .select({
              number: schema.documentVersions.number,
              origin: schema.documentVersions.origin,
              createdAt: schema.documentVersions.createdAt,
            })
            .from(schema.documentVersions)
            .where(
              and(
                eq(schema.documentVersions.documentId, document.id),
                eq(schema.documentVersions.userId, userId),
              ),
            )
            .orderBy(desc(schema.documentVersions.number));
          return documentVersionsResponseSchema.parse({
            current: document.currentVersion,
            versions: versions.map((version) => ({
              ...version,
              createdAt: version.createdAt.toISOString(),
            })),
          });
        });
      },
    );

    // PDF or DOCX of a version (ADR 0020): rendered at each download, never stored; the
    // identity, decrypted only for the header, is never written into the document.
    app.get(
      '/api/documents/:id/export',
      {
        config: {
          rateLimit: {
            max: deps.config.settings.documents.exportsPerMinute,
            timeWindow: '1 minute',
          },
        },
        schema: { params: profileIdParamsSchema, querystring: documentExportQuerySchema },
      },
      async (request, reply) => {
        const { userId } = requireSession(request);
        const { format, version } = request.query;
        const { content, identity, name } = await withUser(deps.db, userId, async (tx) => {
          const [document] = await tx
            .select()
            .from(schema.documents)
            .where(
              and(eq(schema.documents.id, request.params.id), eq(schema.documents.userId, userId)),
            );
          if (!document) throw new HttpError(404, 'not_found');
          const row = await versionOf(tx, userId, document.id, version ?? document.currentVersion);
          if (!row) throw new HttpError(404, 'not_found');
          const parsed = documentContentSchema.parse(row.content);
          // A mail is copied into Mehdi's mailbox, never downloaded.
          if (parsed.kind === 'mail') throw new HttpError(404, 'not_found');
          // A line the anti-invention check blocks never leaves in a file (ADR 0021): the
          // version without AI stays downloadable.
          const lines =
            parsed.kind === 'cv'
              ? [
                  parsed.title,
                  ...(parsed.summary ? [parsed.summary] : []),
                  ...parsed.sections.flatMap((section) =>
                    section.entries.flatMap((entry) => [entry.heading, ...entry.lines]),
                  ),
                ]
              : [
                  parsed.subject,
                  ...(parsed.recipient ? [parsed.recipient] : []),
                  ...parsed.paragraphs.flatMap((paragraph) => paragraph.lines),
                ];
          if (lines.some((line) => line.check?.status === 'blocked')) {
            throw new HttpError(409, 'document_blocked');
          }
          let file = parsed.kind === 'cv' ? `CV - ${parsed.title.text}` : 'Lettre';
          if (document.dossierId) {
            const [dossier] = await tx
              .select({ offerTitle: schema.dossiers.offerTitle })
              .from(schema.dossiers)
              .where(
                and(eq(schema.dossiers.id, document.dossierId), eq(schema.dossiers.userId, userId)),
              );
            if (!dossier) throw new HttpError(404, 'not_found');
            file = `${parsed.kind === 'cv' ? 'CV' : 'Lettre'} - ${dossier.offerTitle}`;
          }
          return { content: parsed, identity: await identityOf(tx, deps, userId), name: file };
        });
        let bytes: Buffer;
        if (content.kind === 'cv') {
          const header = headerOf(identity, {
            licences: content.header.licences,
            language: content.language,
          });
          bytes =
            format === 'pdf'
              ? await renderCvPdf(content, header)
              : await renderCvDocx(content, header);
        } else {
          const header = headerOf(identity, { licences: false, language: content.language });
          const dated = letterDate(identity.commune, new Date(), content.language);
          bytes =
            format === 'pdf'
              ? await renderLetterPdf(content, header, dated)
              : await renderLetterDocx(content, header, dated);
        }
        return reply
          .header('content-type', MEDIA_TYPES[format])
          .header('content-disposition', disposition(name, format))
          .header('cache-control', 'no-store')
          .send(bytes);
      },
    );

    // A line of a letter, a mail or a dossier's CV corrected by hand (ADR 0021): a new version
    // where the line is Mehdi's own words, marked « à la main », never checked, never blocked. A
    // master CV comes from the profile: it is corrected there. An older version is refused.
    app.put(
      '/api/documents/:id/lines',
      {
        schema: {
          params: profileIdParamsSchema,
          body: documentLineEditSchema,
          response: { 200: documentVersionSchema },
        },
      },
      async (request) => {
        const { userId } = requireSession(request);
        const { version, key, text } = request.body;
        return withUser(deps.db, userId, async (tx) => {
          const [document] = await tx
            .select()
            .from(schema.documents)
            .where(
              and(eq(schema.documents.id, request.params.id), eq(schema.documents.userId, userId)),
            )
            .for('update');
          if (!document) throw new HttpError(404, 'not_found');
          if (document.currentVersion !== version) throw new HttpError(409, 'version_conflict');
          const current = await versionOf(tx, userId, document.id, document.currentVersion);
          if (!current) throw new HttpError(404, 'not_found');
          const content = documentContentSchema.parse(current.content);
          let hits = 0;
          const corrected = (line: DocumentLine): DocumentLine => ({
            ...line,
            text: text ?? line.text,
            origin: 'manual',
            check: null,
          });
          const apply = (lines: readonly DocumentLine[]) =>
            lines.flatMap((line) => {
              if (line.key !== key) return [line];
              hits += 1;
              return text === null ? [] : [corrected(line)];
            });
          let next: DocumentContent;
          let header: boolean;
          if (content.kind === 'letter') {
            const subject = content.subject.key === key;
            const recipient = content.recipient?.key === key;
            if (subject && text === null) throw new HttpError(400, 'validation_error');
            header = subject || recipient;
            next = {
              ...content,
              subject: subject ? corrected(content.subject) : content.subject,
              recipient:
                recipient && content.recipient
                  ? text === null
                    ? null
                    : corrected(content.recipient)
                  : content.recipient,
              paragraphs: content.paragraphs
                .map((paragraph) => ({ ...paragraph, lines: apply(paragraph.lines) }))
                .filter((paragraph) => paragraph.lines.length > 0),
            };
          } else if (content.kind === 'mail') {
            const subject = content.subject.key === key;
            if (subject && text === null) throw new HttpError(400, 'validation_error');
            header = subject;
            next = {
              ...content,
              subject: subject ? corrected(content.subject) : content.subject,
              lines: apply(content.lines),
            };
          } else if (document.dossierId) {
            // The CV of a dossier, a copy that Claude may have translated; a master CV comes
            // from the profile and is corrected there.
            const title = content.title.key === key;
            const summary = content.summary?.key === key;
            if (title && text === null) throw new HttpError(400, 'validation_error');
            header = title || summary;
            next = {
              ...content,
              title: title ? corrected(content.title) : content.title,
              summary:
                summary && content.summary
                  ? text === null
                    ? null
                    : corrected(content.summary)
                  : content.summary,
              sections: content.sections
                .map((section) => ({
                  ...section,
                  entries: section.entries.flatMap((entry) => {
                    if (entry.heading.key !== key || !entry.heading.text) {
                      return [{ ...entry, lines: apply(entry.lines) }];
                    }
                    hits += 1;
                    // Taking out a heading takes out its entry.
                    return text === null ? [] : [{ ...entry, heading: corrected(entry.heading) }];
                  }),
                }))
                .filter((section) => section.entries.length > 0),
            };
          } else {
            throw new HttpError(404, 'not_found');
          }
          if (!header && hits === 0) throw new HttpError(404, 'not_found');
          const number = await appendDocumentVersion(
            tx,
            userId,
            document.id,
            documentContentSchema.parse(next),
            'manual',
          );
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'document.line_corrected',
            outcome: 'success',
            targetType: 'document',
            targetId: document.id,
            requestId: request.id,
            metadata: { removed: text === null },
          });
          const saved = await versionOf(tx, userId, document.id, number ?? 0);
          if (!saved) throw new HttpError(404, 'not_found');
          return documentVersionSchema.parse({
            documentId: document.id,
            number: saved.number,
            origin: saved.origin,
            createdAt: saved.createdAt.toISOString(),
            content: saved.content,
          });
        });
      },
    );

    // An earlier version of a dossier's document brought back (phase 4 plan, section 7): a new
    // version with its content, origin « rétablie ». A master CV is rebuilt from its choices.
    app.post(
      '/api/documents/:id/restore',
      {
        schema: {
          params: profileIdParamsSchema,
          body: documentRestoreSchema,
          response: { 200: documentVersionSchema },
        },
      },
      async (request) => {
        const { userId } = requireSession(request);
        const { version, from } = request.body;
        return withUser(deps.db, userId, async (tx) => {
          const [document] = await tx
            .select()
            .from(schema.documents)
            .where(
              and(eq(schema.documents.id, request.params.id), eq(schema.documents.userId, userId)),
            )
            .for('update');
          if (!document?.dossierId) throw new HttpError(404, 'not_found');
          if (document.currentVersion !== version) throw new HttpError(409, 'version_conflict');
          const source = await versionOf(tx, userId, document.id, from);
          if (!source) throw new HttpError(404, 'not_found');
          let number = document.currentVersion;
          if (from !== version) {
            number =
              (await appendDocumentVersion(
                tx,
                userId,
                document.id,
                documentContentSchema.parse(source.content),
                'restored',
              )) ?? number;
            await recordAudit(tx, {
              actorType: 'user',
              actorUserId: userId,
              action: 'document.version_restored',
              outcome: 'success',
              targetType: 'document',
              targetId: document.id,
              requestId: request.id,
              metadata: { from },
            });
          }
          const saved = await versionOf(tx, userId, document.id, number);
          if (!saved) throw new HttpError(404, 'not_found');
          return documentVersionSchema.parse({
            documentId: document.id,
            number: saved.number,
            origin: saved.origin,
            createdAt: saved.createdAt.toISOString(),
            content: saved.content,
          });
        });
      },
    );

    app.get(
      '/api/documents/:id/versions/:number',
      { schema: { params: documentVersionParamsSchema, response: { 200: documentVersionSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, async (tx) => {
          const version = await versionOf(tx, userId, request.params.id, request.params.number);
          if (!version) throw new HttpError(404, 'not_found');
          return documentVersionSchema.parse({
            documentId: version.documentId,
            number: version.number,
            origin: version.origin,
            createdAt: version.createdAt.toISOString(),
            content: version.content,
          });
        });
      },
    );
  };
}

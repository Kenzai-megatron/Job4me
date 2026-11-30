import {
  availableConnectors,
  careerPageOf,
  defaultEmployerName,
  employerPageUrl,
  lockedByUsageMode,
} from '@job4me/collect';
import {
  type EmployerPage,
  employerPageCreateSchema,
  employerPageParamsSchema,
  employerPageSchema,
  employerPagesResponseSchema,
  employerPageUpdateSchema,
  okResponseSchema,
  passSchema,
} from '@job4me/contracts';
import {
  and,
  asc,
  count,
  eq,
  type EmployerPageRow,
  recordAudit,
  schema,
  type Transaction,
  withUser,
} from '@job4me/db';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AppDeps } from '../../context';
import { HttpError } from '../../errors';
import { requireSession } from '../auth/guards';
import { createPass, queuePass } from './passes';

// The career pages Mehdi follows (phase 7 plan, section 10; ADR 0028). The API reads the address
// he pastes to find the software and the employer's identifier, and never opens it: only the
// worker calls the software's API, on its fixed host. Every query filters on the signed-in
// account and runs under row-level security for it (ADR 0011).

const pages = schema.employerPages;

function toPage(row: EmployerPageRow): EmployerPage {
  return employerPageSchema.parse({
    id: row.id,
    ats: row.ats,
    name: row.name,
    board: row.board,
    instance: row.instance,
    site: row.site,
    url: employerPageUrl({
      ats: row.ats as EmployerPage['ats'],
      board: row.board,
      instance: row.instance,
      site: row.site,
    }),
    enabled: row.enabled,
    status: row.status,
    read: row.readCount,
    found: row.foundCount,
    checkedAt: row.checkedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
  });
}

async function pageOf(tx: Transaction, userId: string, id: string): Promise<EmployerPageRow> {
  const [row] = await tx
    .select()
    .from(pages)
    .where(and(eq(pages.id, id), eq(pages.userId, userId)));
  if (!row) throw new HttpError(404, 'employer_page_not_found');
  return row;
}

export function employerPageRoutes(deps: AppDeps): FastifyPluginAsyncZod {
  const { settings } = deps.config;
  const connectors = () => deps.connectors ?? availableConnectors(settings);
  /** The source that reads a software's pages on this machine, when it may run. */
  const sourceFor = (ats: string) => {
    const connector = connectors().find((item) => item.employerPages === ats);
    return connector && !lockedByUsageMode(connector, settings) ? connector : null;
  };

  /**
   * A test pass of the page's source: its log, and what it found at each of its pages. Null when
   * the source cannot run here (not on this machine, or reserved for personal use).
   */
  async function test(userId: string, ats: string, requestId: string) {
    const connector = sourceFor(ats);
    if (!connector || !deps.queue) return null;
    const { pass, created } = await withUser(deps.db, userId, (tx) =>
      createPass(tx, settings, {
        userId,
        trigger: 'test',
        sources: [connector.name],
        actor: 'user',
        requestId,
      }),
    );
    if (created) await queuePass(deps.queue, userId, pass.id);
    return pass;
  }

  return async (app) => {
    app.get(
      '/api/employer-pages',
      { schema: { response: { 200: employerPagesResponseSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        const rows = await withUser(deps.db, userId, (tx) =>
          tx
            .select()
            .from(pages)
            .where(eq(pages.userId, userId))
            .orderBy(asc(pages.createdAt), asc(pages.id)),
        );
        return { pages: rows.map(toPage), max: settings.collect.employerPages.max };
      },
    );

    // Added, then tested at once when its source may run here (phase 7 plan, hypothesis 3).
    app.post(
      '/api/employer-pages',
      {
        config: {
          rateLimit: { max: settings.collect.test.requestsPerHour * 5, timeWindow: '1 hour' },
        },
        schema: { body: employerPageCreateSchema, response: { 201: employerPageSchema } },
      },
      async (request, reply) => {
        const { userId } = requireSession(request);
        const parts = careerPageOf(request.body.url);
        if (!parts) throw new HttpError(400, 'employer_page_invalid');
        const row = await withUser(deps.db, userId, async (tx) => {
          const [counted] = await tx
            .select({ value: count() })
            .from(pages)
            .where(eq(pages.userId, userId));
          if ((counted?.value ?? 0) >= settings.collect.employerPages.max) {
            throw new HttpError(409, 'employer_page_limit');
          }
          const [created] = await tx
            .insert(pages)
            .values({ userId, ...parts, name: request.body.name ?? defaultEmployerName(parts) })
            .onConflictDoNothing()
            .returning();
          if (!created) throw new HttpError(409, 'employer_page_exists');
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'employer_page.added',
            outcome: 'success',
            targetType: 'employer_page',
            targetId: created.id,
            requestId: request.id,
            metadata: { ats: created.ats },
          });
          return created;
        });
        await test(userId, row.ats, request.id);
        return reply.code(201).send(toPage(row));
      },
    );

    app.patch(
      '/api/employer-pages/:id',
      {
        schema: {
          params: employerPageParamsSchema,
          body: employerPageUpdateSchema,
          response: { 200: employerPageSchema },
        },
      },
      async (request) => {
        const { userId } = requireSession(request);
        const row = await withUser(deps.db, userId, async (tx) => {
          await pageOf(tx, userId, request.params.id);
          const [updated] = await tx
            .update(pages)
            .set({
              ...(request.body.enabled === undefined ? {} : { enabled: request.body.enabled }),
              ...(request.body.name === undefined ? {} : { name: request.body.name }),
              updatedAt: new Date(),
            })
            .where(and(eq(pages.id, request.params.id), eq(pages.userId, userId)))
            .returning();
          return updated!;
        });
        return toPage(row);
      },
    );

    app.delete(
      '/api/employer-pages/:id',
      { schema: { params: employerPageParamsSchema, response: { 200: okResponseSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        await withUser(deps.db, userId, async (tx) => {
          const row = await pageOf(tx, userId, request.params.id);
          await tx.delete(pages).where(and(eq(pages.id, row.id), eq(pages.userId, userId)));
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'employer_page.removed',
            outcome: 'success',
            targetType: 'employer_page',
            targetId: row.id,
            requestId: request.id,
            metadata: { ats: row.ats },
          });
        });
        return { ok: true as const };
      },
    );

    app.post(
      '/api/employer-pages/:id/test',
      {
        config: {
          rateLimit: { max: settings.collect.test.requestsPerHour, timeWindow: '1 hour' },
        },
        schema: { params: employerPageParamsSchema, response: { 200: passSchema } },
      },
      async (request) => {
        const { userId } = requireSession(request);
        if (!deps.queue) throw new HttpError(503, 'internal_error');
        const row = await withUser(deps.db, userId, (tx) => pageOf(tx, userId, request.params.id));
        const connector = connectors().find((item) => item.employerPages === row.ats);
        if (!connector) throw new HttpError(404, 'source_unknown');
        if (lockedByUsageMode(connector, settings)) {
          throw new HttpError(409, 'source_commercial_mode');
        }
        return (await test(userId, row.ats, request.id))!;
      },
    );
  };
}

import {
  type Application,
  type ApplicationStatus,
  applicationListSchema,
  applicationSchema,
  applicationStatusChangeSchema,
  applicationSummarySchema,
  type DossierStatus,
  manualTransitions,
  profileIdParamsSchema,
} from '@job4me/contracts';
import {
  and,
  asc,
  type ApplicationRow,
  desc,
  eq,
  recordAudit,
  schema,
  type Transaction,
  withUser,
} from '@job4me/db';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppDeps } from '../../context';
import { HttpError } from '../../errors';
import { requireSession } from '../auth/guards';
import { loadOffers } from '../collect/offers';

// Applications (phase 5 plan, sections 3 and 6; ADR 0025): one per dossier, followed from « dossier
// prêt » to « archivée ». No mail leaves here: an application by a site is marked sent by Mehdi,
// and the sending statuses belong to the send service (lot 3). Every query filters on the
// signed-in account and runs under row-level security for it (ADR 0011).

const listQuerySchema = z.object({ dossierId: z.uuid().optional() });

function summaryOf(row: ApplicationRow) {
  return applicationSummarySchema.parse({
    id: row.id,
    offerId: row.offerId,
    dossierId: row.dossierId,
    offerTitle: row.offerTitle,
    offerCompany: row.offerCompany,
    channel: row.channel,
    status: row.status,
    applyUrl: row.applyUrl,
    sentAt: row.sentAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  });
}

/**
 * The statuses Mehdi may move an application to by hand: a mail is never marked sent by hand, and
 * « dossier prêt » waits for its dossier to be ready.
 */
function nextOf(row: ApplicationRow, dossierStatus: DossierStatus | null): ApplicationStatus[] {
  const next = manualTransitions[row.status as ApplicationStatus] ?? [];
  return next.filter(
    (status) =>
      !(row.channel === 'mail' && status === 'sent') &&
      !(status === 'ready' && row.status === 'to_review' && dossierStatus !== 'ready'),
  );
}

async function dossierStatusOf(tx: Transaction, userId: string, row: ApplicationRow) {
  if (!row.dossierId) return null;
  const [dossier] = await tx
    .select({ status: schema.dossiers.status })
    .from(schema.dossiers)
    .where(and(eq(schema.dossiers.id, row.dossierId), eq(schema.dossiers.userId, userId)));
  return (dossier?.status as DossierStatus | undefined) ?? null;
}

async function applicationRow(tx: Transaction, userId: string, id: string) {
  const [row] = await tx
    .select()
    .from(schema.applications)
    .where(and(eq(schema.applications.id, id), eq(schema.applications.userId, userId)));
  return row ?? null;
}

async function loadApplication(
  tx: Transaction,
  userId: string,
  row: ApplicationRow,
): Promise<Application> {
  const events = await tx
    .select()
    .from(schema.applicationEvents)
    .where(
      and(
        eq(schema.applicationEvents.applicationId, row.id),
        eq(schema.applicationEvents.userId, userId),
      ),
    )
    .orderBy(asc(schema.applicationEvents.createdAt), asc(schema.applicationEvents.id));
  const dossierStatus = await dossierStatusOf(tx, userId, row);
  return applicationSchema.parse({
    ...summaryOf(row),
    dossierStatus,
    events: events.map((event) => ({
      fromStatus: event.fromStatus,
      toStatus: event.toStatus,
      actor: event.actor,
      note: event.note,
      at: event.createdAt.toISOString(),
    })),
    next: nextOf(row, dossierStatus),
  });
}

export function applicationRoutes(deps: AppDeps): FastifyPluginAsyncZod {
  return async (app) => {
    // Following the application of a dossier: by its site for now (lot 1); one per dossier.
    app.post(
      '/api/dossiers/:id/application',
      { schema: { params: profileIdParamsSchema, response: { 200: applicationSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, async (tx) => {
          const [dossier] = await tx
            .select()
            .from(schema.dossiers)
            .where(
              and(eq(schema.dossiers.id, request.params.id), eq(schema.dossiers.userId, userId)),
            );
          if (!dossier) throw new HttpError(404, 'not_found');
          const [existing] = await tx
            .select()
            .from(schema.applications)
            .where(
              and(
                eq(schema.applications.dossierId, dossier.id),
                eq(schema.applications.userId, userId),
              ),
            );
          if (existing) return loadApplication(tx, userId, existing);
          const [offer] = dossier.offerId ? await loadOffers(tx, userId, [dossier.offerId]) : [];
          const status: ApplicationStatus = dossier.status === 'ready' ? 'ready' : 'to_review';
          const [row] = await tx
            .insert(schema.applications)
            .values({
              userId,
              offerId: dossier.offerId,
              dossierId: dossier.id,
              offerTitle: dossier.offerTitle,
              offerCompany: dossier.offerCompany,
              channel: 'site',
              status,
              applyUrl: offer?.url ?? null,
            })
            .returning();
          await tx.insert(schema.applicationEvents).values({
            userId,
            applicationId: row!.id,
            fromStatus: null,
            toStatus: status,
            actor: 'user',
          });
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'application.created',
            outcome: 'success',
            targetType: 'application',
            targetId: row!.id,
            requestId: request.id,
            metadata: { channel: 'site' },
          });
          return loadApplication(tx, userId, row!);
        });
      },
    );

    app.get(
      '/api/applications',
      { schema: { querystring: listQuerySchema, response: { 200: applicationListSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        const { dossierId } = request.query;
        return withUser(deps.db, userId, async (tx) => {
          const rows = await tx
            .select()
            .from(schema.applications)
            .where(
              and(
                eq(schema.applications.userId, userId),
                ...(dossierId ? [eq(schema.applications.dossierId, dossierId)] : []),
              ),
            )
            .orderBy(desc(schema.applications.updatedAt), desc(schema.applications.id))
            .limit(500);
          return { applications: rows.map(summaryOf) };
        });
      },
    );

    app.get(
      '/api/applications/:id',
      { schema: { params: profileIdParamsSchema, response: { 200: applicationSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, async (tx) => {
          const row = await applicationRow(tx, userId, request.params.id);
          if (!row) throw new HttpError(404, 'not_found');
          return loadApplication(tx, userId, row);
        });
      },
    );

    // A change Mehdi makes by hand, among the ones allowed from the current status.
    app.post(
      '/api/applications/:id/status',
      {
        schema: {
          params: profileIdParamsSchema,
          body: applicationStatusChangeSchema,
          response: { 200: applicationSchema },
        },
      },
      async (request) => {
        const { userId } = requireSession(request);
        const { status, note } = request.body;
        return withUser(deps.db, userId, async (tx) => {
          const [row] = await tx
            .select()
            .from(schema.applications)
            .where(
              and(
                eq(schema.applications.id, request.params.id),
                eq(schema.applications.userId, userId),
              ),
            )
            .for('update');
          if (!row) throw new HttpError(404, 'not_found');
          if (!nextOf(row, await dossierStatusOf(tx, userId, row)).includes(status)) {
            throw new HttpError(409, 'status_not_allowed');
          }
          const now = new Date();
          const [updated] = await tx
            .update(schema.applications)
            .set({
              status,
              updatedAt: now,
              ...(status === 'sent' && !row.sentAt ? { sentAt: now } : {}),
              ...(status === 'followed_up' ? { followedUpAt: now } : {}),
            })
            .where(and(eq(schema.applications.id, row.id), eq(schema.applications.userId, userId)))
            .returning();
          await tx.insert(schema.applicationEvents).values({
            userId,
            applicationId: row.id,
            fromStatus: row.status,
            toStatus: status,
            actor: 'user',
            note,
          });
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'application.status_changed',
            outcome: 'success',
            targetType: 'application',
            targetId: row.id,
            requestId: request.id,
            metadata: { from: row.status, to: status },
          });
          return loadApplication(tx, userId, updated!);
        });
      },
    );
  };
}

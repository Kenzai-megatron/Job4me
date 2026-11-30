import {
  type Application,
  type ApplicationStatus,
  applicationChannelChangeSchema,
  applicationFollowUpActionSchema,
  type FollowUpStatus,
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
import { buildFollowUp, labelsOf } from '@job4me/documents';
import { loadPieces, nextInWindow, recipientOf, rulesOf, windowRules } from '@job4me/sending';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AppDeps } from '../../context';
import { HttpError } from '../../errors';
import { requireSession } from '../auth/guards';
import { loadOffers } from '../collect/offers';
import { evaluationOf, mailboxReady, sendingOf } from '../sending/evaluate';
import { identityOf } from '../documents/store';
import { clock } from '../auth/clock';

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
 * The statuses Mehdi may move an application to by hand. By the site: « dossier prêt », then
 * marked sent. By mail: « en attente d'approbation » instead, and « envoyée » only for a mail
 * that may have left (« à vérifier »): the queue alone sends. Leaving « à examiner » waits for a
 * ready dossier.
 */
function nextOf(row: ApplicationRow, dossierStatus: DossierStatus | null): ApplicationStatus[] {
  const next = manualTransitions[row.status as ApplicationStatus] ?? [];
  const mail = row.channel === 'mail';
  return next.filter((status) => {
    if (status === (mail ? 'ready' : 'awaiting_approval')) return false;
    if (mail && status === 'sent' && row.status !== 'to_verify') return false;
    const waiting = status === 'ready' || status === 'awaiting_approval';
    return !(waiting && row.status === 'to_review' && dossierStatus !== 'ready');
  });
}

/** Where an application stands once its channel is known and its dossier is (or not) ready. */
function startingStatus(channel: 'mail' | 'site', dossierReady: boolean): ApplicationStatus {
  if (!dossierReady) return 'to_review';
  return channel === 'mail' ? 'awaiting_approval' : 'ready';
}

async function dossierStatusOf(tx: Transaction, userId: string, row: ApplicationRow) {
  if (!row.dossierId) return null;
  const [dossier] = await tx
    .select({ status: schema.dossiers.status })
    .from(schema.dossiers)
    .where(and(eq(schema.dossiers.id, row.dossierId), eq(schema.dossiers.userId, userId)));
  return (dossier?.status as DossierStatus | undefined) ?? null;
}

/** The follow-up of an application by mail, with the text it would send (ADR 0025). */
async function followUpOf(tx: Transaction, deps: AppDeps, userId: string, row: ApplicationRow) {
  if (!row.followUpStatus) return null;
  let preview: { subject: string; text: string } | null = null;
  if (
    row.channel === 'mail' &&
    row.sentAt &&
    (row.followUpStatus === 'proposed' || row.followUpStatus === 'scheduled')
  ) {
    const pieces = row.dossierId ? await loadPieces(tx, userId, row.dossierId) : null;
    const identity = await identityOf(tx, deps, userId);
    const language = pieces?.mail.content.language ?? 'fr';
    preview = buildFollowUp({
      language,
      title: row.offerTitle,
      subject:
        pieces?.mail.content.subject.text ??
        labelsOf(language).formulas.mailSubject(row.offerTitle),
      sentAt: row.sentAt,
      name: identity.fullName?.trim() || null,
      body: row.followUpBody,
    });
  }
  return {
    status: row.followUpStatus as FollowUpStatus,
    proposedAt: row.followUpProposedAt?.toISOString() ?? null,
    scheduledAt: row.followUpScheduledAt?.toISOString() ?? null,
    sentAt: row.followUpStatus === 'sent' ? (row.followedUpAt?.toISOString() ?? null) : null,
    to: row.followUpTo,
    preview,
  };
}

/** The application, locked until the transaction ends: the queue and Mehdi never cross. */
async function lockedApplication(tx: Transaction, userId: string, id: string) {
  const [row] = await tx
    .select()
    .from(schema.applications)
    .where(and(eq(schema.applications.id, id), eq(schema.applications.userId, userId)))
    .for('update');
  if (!row) throw new HttpError(404, 'not_found');
  return row;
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
  deps: AppDeps,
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
    recipient: row.recipient,
    sending: await sendingOf(tx, deps, userId, row),
    scheduledAt: row.scheduledAt?.toISOString() ?? null,
    approvedAt: row.approvedAt?.toISOString() ?? null,
    heldAt: row.heldAt?.toISOString() ?? null,
    heldReasons: row.heldReasons ?? [],
    sentTo: row.sentTo,
    sentInTestMode: row.sentInTestMode,
    replyDetectedAt: row.replyDetectedAt?.toISOString() ?? null,
    followUp: await followUpOf(tx, deps, userId, row),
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
          if (existing) return loadApplication(tx, deps, userId, existing);
          const [offer] = dossier.offerId
            ? await loadOffers(
                tx,
                userId,
                [dossier.offerId],
                deps.config.settings.scoring.alert.threshold,
              )
            : [];
          // By mail when the offer gives an address, found by code (ADR 0024); else by its site.
          const recipient = await recipientOf(
            tx,
            deps.config.settings,
            userId,
            dossier.offerId,
            dossier.offerCompany,
          );
          const channel = recipient.address ? 'mail' : 'site';
          const status = startingStatus(channel, dossier.status === 'ready');
          const [row] = await tx
            .insert(schema.applications)
            .values({
              userId,
              offerId: dossier.offerId,
              dossierId: dossier.id,
              offerTitle: dossier.offerTitle,
              offerCompany: dossier.offerCompany,
              channel,
              status,
              applyUrl: offer?.url ?? null,
              recipient: recipient.address,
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
            metadata: { channel, recipient: recipient.reason },
          });
          return loadApplication(tx, deps, userId, row!);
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
          return loadApplication(tx, deps, userId, row);
        });
      },
    );

    // « Approuver l'envoi » (decision D4): every guard checked now; the mail is scheduled after the
    // cancellation delay, in the sending window, and the queue checks everything again then.
    app.post(
      '/api/applications/:id/approve',
      { schema: { params: profileIdParamsSchema, response: { 200: applicationSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        const now = clock(deps)();
        return withUser(deps.db, userId, async (tx) => {
          const row = await lockedApplication(tx, userId, request.params.id);
          if (row.channel !== 'mail' || row.status !== 'awaiting_approval') {
            throw new HttpError(409, 'status_not_allowed');
          }
          const { evaluation, rules } = await evaluationOf(tx, deps, userId, row);
          if (evaluation.guards.length > 0) throw new HttpError(409, 'send_blocked');
          const window = windowRules(rules).window;
          const at = nextInWindow(
            new Date(now.getTime() + rules.cancelDelayMinutes * 60_000),
            window,
          );
          if (!at) throw new HttpError(409, 'send_blocked');
          const [updated] = await tx
            .update(schema.applications)
            .set({
              status: 'scheduled',
              scheduledAt: at,
              approvedAt: now,
              heldAt: null,
              heldReasons: null,
              updatedAt: now,
            })
            .where(and(eq(schema.applications.id, row.id), eq(schema.applications.userId, userId)))
            .returning();
          await tx.insert(schema.applicationEvents).values({
            userId,
            applicationId: row.id,
            fromStatus: row.status,
            toStatus: 'scheduled',
            actor: 'user',
          });
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'application.approved',
            outcome: 'success',
            targetType: 'application',
            targetId: row.id,
            requestId: request.id,
            metadata: {
              scheduledAt: at.toISOString(),
              testMode: rules.testMode,
              gates: evaluation.gates.map((gate) => gate.name).join(','),
            },
          });
          return loadApplication(tx, deps, userId, updated!);
        });
      },
    );

    // « Annuler » until the mail leaves: back to approval. Too late once the queue took it.
    app.post(
      '/api/applications/:id/cancel',
      { schema: { params: profileIdParamsSchema, response: { 200: applicationSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        const now = clock(deps)();
        return withUser(deps.db, userId, async (tx) => {
          const row = await lockedApplication(tx, userId, request.params.id);
          if (row.status !== 'scheduled') throw new HttpError(409, 'status_not_allowed');
          const [updated] = await tx
            .update(schema.applications)
            .set({
              status: 'awaiting_approval',
              scheduledAt: null,
              approvedAt: null,
              updatedAt: now,
            })
            .where(and(eq(schema.applications.id, row.id), eq(schema.applications.userId, userId)))
            .returning();
          await tx.insert(schema.applicationEvents).values({
            userId,
            applicationId: row.id,
            fromStatus: 'scheduled',
            toStatus: 'awaiting_approval',
            actor: 'user',
          });
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'application.cancelled',
            outcome: 'success',
            targetType: 'application',
            targetId: row.id,
            requestId: request.id,
          });
          return loadApplication(tx, deps, userId, updated!);
        });
      },
    );

    // The follow-up (ADR 0025): scheduled by Mehdi after the cancellation delay, in the window;
    // cancelled until it leaves; or declined. A site application only has the reminder.
    app.post(
      '/api/applications/:id/follow-up',
      {
        schema: {
          params: profileIdParamsSchema,
          body: applicationFollowUpActionSchema,
          response: { 200: applicationSchema },
        },
      },
      async (request) => {
        const { userId } = requireSession(request);
        const { action } = request.body;
        const now = clock(deps)();
        return withUser(deps.db, userId, async (tx) => {
          const row = await lockedApplication(tx, userId, request.params.id);
          const where = and(
            eq(schema.applications.id, row.id),
            eq(schema.applications.userId, userId),
          );
          let values: Partial<typeof schema.applications.$inferInsert>;
          if (action === 'schedule') {
            if (
              row.channel !== 'mail' ||
              row.status !== 'sent' ||
              row.followUpStatus !== 'proposed'
            ) {
              throw new HttpError(409, 'status_not_allowed');
            }
            const rules = await rulesOf(tx, userId, deps.config.settings);
            if (rules.stoppedAt || rules.suspendedAt || !(await mailboxReady(tx, deps, userId))) {
              throw new HttpError(409, 'send_blocked');
            }
            const at = nextInWindow(
              new Date(now.getTime() + rules.cancelDelayMinutes * 60_000),
              windowRules(rules).window,
            );
            if (!at) throw new HttpError(409, 'send_blocked');
            values = {
              followUpStatus: 'scheduled',
              followUpScheduledAt: at,
              heldAt: null,
              heldReasons: null,
            };
          } else if (action === 'cancel') {
            if (row.followUpStatus !== 'scheduled') throw new HttpError(409, 'status_not_allowed');
            values = { followUpStatus: 'proposed', followUpScheduledAt: null };
          } else {
            if (row.followUpStatus !== 'proposed') throw new HttpError(409, 'status_not_allowed');
            values = { followUpStatus: 'declined' };
          }
          const [updated] = await tx
            .update(schema.applications)
            .set({ ...values, updatedAt: now })
            .where(where)
            .returning();
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: `application.follow_up_${action === 'schedule' ? 'scheduled' : action === 'cancel' ? 'cancelled' : 'declined'}`,
            outcome: 'success',
            targetType: 'application',
            targetId: row.id,
            requestId: request.id,
          });
          return loadApplication(tx, deps, userId, updated!);
        });
      },
    );

    // By mail to the offer's address, or through its site, while nothing is on its way.
    app.post(
      '/api/applications/:id/channel',
      {
        schema: {
          params: profileIdParamsSchema,
          body: applicationChannelChangeSchema,
          response: { 200: applicationSchema },
        },
      },
      async (request) => {
        const { userId } = requireSession(request);
        const { channel } = request.body;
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
          if (!['to_review', 'ready', 'awaiting_approval'].includes(row.status)) {
            throw new HttpError(409, 'status_not_allowed');
          }
          if (row.channel === channel) return loadApplication(tx, deps, userId, row);
          let recipient = row.recipient;
          if (channel === 'mail') {
            recipient = (
              await recipientOf(tx, deps.config.settings, userId, row.offerId, row.offerCompany)
            ).address;
            if (!recipient) throw new HttpError(409, 'no_recipient');
          }
          const dossierStatus = await dossierStatusOf(tx, userId, row);
          const status = startingStatus(channel, dossierStatus === 'ready');
          const now = new Date();
          const [updated] = await tx
            .update(schema.applications)
            .set({ channel, recipient, status, updatedAt: now })
            .where(and(eq(schema.applications.id, row.id), eq(schema.applications.userId, userId)))
            .returning();
          if (status !== row.status) {
            await tx.insert(schema.applicationEvents).values({
              userId,
              applicationId: row.id,
              fromStatus: row.status,
              toStatus: status,
              actor: 'user',
            });
          }
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'application.channel_changed',
            outcome: 'success',
            targetType: 'application',
            targetId: row.id,
            requestId: request.id,
            metadata: { channel },
          });
          return loadApplication(tx, deps, userId, updated!);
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
              ...(row.followUpStatus === 'proposed' || row.followUpStatus === 'scheduled'
                ? { followUpStatus: 'declined', followUpScheduledAt: null }
                : {}),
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
          return loadApplication(tx, deps, userId, updated!);
        });
      },
    );
  };
}

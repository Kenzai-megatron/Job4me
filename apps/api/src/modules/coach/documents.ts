import {
  type ApplicationCoach,
  applicationCoachSchema,
  type CoachDocument,
  coachDocumentSchema,
  type CoachDocumentKind,
  followUpDraftSchema,
  followUpDraftUseSchema,
  QUEUES,
} from '@job4me/contracts';
import { and, desc, eq, recordAudit, schema, sql, type Transaction, withUser } from '@job4me/db';
import { currentPlan } from '@job4me/plans';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppDeps } from '../../context';
import { HttpError } from '../../errors';
import { clock } from '../auth/clock';
import { requireSession } from '../auth/guards';

// The coach's documents of an application (phase 6 plan, section 7; ADR 0027): the interview
// preparation and the follow-up draft, queued for the worker, which checks every line; and the
// adoption of a draft whose every line passed, sent then in place of the template's sentence.

const params = z.object({ id: z.uuid() });

/** Counted per account once the session is read: behind Tailscale every request shares an address. */
const perAccount = {
  hook: 'preHandler' as const,
  keyGenerator: (request: FastifyRequest) => request.session?.userId ?? request.ip,
};

export function coachDocumentRoutes(deps: AppDeps): FastifyPluginAsyncZod {
  const settings = deps.config.settings;
  const limits = settings.ai.coach;
  const documents = schema.coachDocuments;

  function documentOf(
    row: typeof documents.$inferSelect | undefined,
    now: Date,
  ): CoachDocument | null {
    if (!row) return null;
    const late =
      (row.status === 'queued' || row.status === 'running') &&
      row.updatedAt.getTime() < now.getTime() - limits.staleAfterMs;
    return coachDocumentSchema.parse({
      id: row.id,
      kind: row.kind,
      applicationId: row.applicationId,
      status: late ? 'failed' : row.status,
      errorCode: late ? 'ai_failed' : row.errorCode,
      content: row.status === 'done' ? row.content : null,
      createdAt: row.createdAt.toISOString(),
    });
  }

  async function applicationOf(tx: Transaction, userId: string, id: string) {
    const [row] = await tx
      .select()
      .from(schema.applications)
      .where(and(eq(schema.applications.id, id), eq(schema.applications.userId, userId)));
    if (!row) throw new HttpError(404, 'not_found');
    return row;
  }

  async function latest(
    tx: Transaction,
    userId: string,
    applicationId: string,
    kind: CoachDocumentKind,
  ) {
    const [row] = await tx
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.userId, userId),
          eq(documents.applicationId, applicationId),
          eq(documents.kind, kind),
        ),
      )
      .orderBy(desc(documents.createdAt), desc(documents.id))
      .limit(1);
    return row;
  }

  async function view(
    tx: Transaction,
    userId: string,
    id: string,
    now: Date,
  ): Promise<ApplicationCoach> {
    const application = await applicationOf(tx, userId, id);
    const plan = await currentPlan(tx, settings, userId);
    return {
      allowed: plan.features.coach,
      interview: documentOf(await latest(tx, userId, id, 'interview_prep'), now),
      followUp: documentOf(await latest(tx, userId, id, 'follow_up_draft'), now),
      followUpBody: application.followUpBody,
    };
  }

  /** Queues a document of the coach, unless one of its kind is already on its way. */
  async function ask(
    request: FastifyRequest,
    userId: string,
    id: string,
    kind: 'interview_prep' | 'follow_up_draft',
  ) {
    if (!deps.queue) throw new HttpError(503, 'internal_error');
    const queue = deps.queue;
    const now = clock(deps)();
    const queued = await withUser(deps.db, userId, async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${`coach:${userId}`}, 0))`,
      );
      const plan = await currentPlan(tx, settings, userId);
      if (!plan.features.coach) throw new HttpError(403, 'plan_required');
      const application = await applicationOf(tx, userId, id);
      // A follow-up answers a mail that left.
      if (kind === 'follow_up_draft' && (application.channel !== 'mail' || !application.sentAt)) {
        throw new HttpError(409, 'status_not_allowed');
      }
      const current = documentOf(await latest(tx, userId, id, kind), now);
      if (current && (current.status === 'queued' || current.status === 'running')) return null;
      const [row] = await tx
        .insert(documents)
        .values({
          userId,
          kind,
          applicationId: id,
          status: 'queued',
          createdAt: now,
          updatedAt: now,
        })
        .returning({ id: documents.id });
      await recordAudit(tx, {
        actorType: 'user',
        actorUserId: userId,
        action: `coach.${kind}_requested`,
        outcome: 'success',
        targetType: 'application',
        targetId: id,
        requestId: request.id,
        metadata: {},
      });
      return row!.id;
    });
    if (queued) await queue.send(QUEUES.coachDocument, { userId, documentId: queued });
    return withUser(deps.db, userId, (tx) => view(tx, userId, id, now));
  }

  return async (app) => {
    app.get(
      '/api/applications/:id/coach',
      { schema: { params, response: { 200: applicationCoachSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, (tx) =>
          view(tx, userId, request.params.id, clock(deps)()),
        );
      },
    );

    const limited = {
      rateLimit: { max: limits.documentsPerHour, timeWindow: '1 hour', ...perAccount },
    };
    app.post(
      '/api/applications/:id/interview-prep',
      { config: limited, schema: { params, response: { 200: applicationCoachSchema } } },
      async (request) =>
        ask(request, requireSession(request).userId, request.params.id, 'interview_prep'),
    );
    app.post(
      '/api/applications/:id/follow-up-draft',
      { config: limited, schema: { params, response: { 200: applicationCoachSchema } } },
      async (request) =>
        ask(request, requireSession(request).userId, request.params.id, 'follow_up_draft'),
    );

    // Adopting a draft (or going back to the template): never once the follow-up is on its way.
    app.post(
      '/api/applications/:id/follow-up-draft/use',
      {
        schema: { params, body: followUpDraftUseSchema, response: { 200: applicationCoachSchema } },
      },
      async (request) => {
        const { userId } = requireSession(request);
        const { id } = request.params;
        const now = clock(deps)();
        return withUser(deps.db, userId, async (tx) => {
          const application = await applicationOf(tx, userId, id);
          if (['scheduled', 'sending', 'sent'].includes(application.followUpStatus ?? '')) {
            throw new HttpError(409, 'status_not_allowed');
          }
          let body: string | null = null;
          if (request.body.documentId) {
            const [row] = await tx
              .select()
              .from(documents)
              .where(
                and(
                  eq(documents.id, request.body.documentId),
                  eq(documents.userId, userId),
                  eq(documents.applicationId, id),
                  eq(documents.kind, 'follow_up_draft'),
                  eq(documents.status, 'done'),
                ),
              );
            if (!row) throw new HttpError(404, 'not_found');
            const draft = followUpDraftSchema.safeParse(row.content);
            if (
              !draft.success ||
              draft.data.lines.length === 0 ||
              draft.data.lines.some((line) => line.check.status !== 'ok')
            ) {
              throw new HttpError(409, 'document_blocked');
            }
            body = draft.data.lines.map((line) => line.text).join(' ');
          }
          await tx
            .update(schema.applications)
            .set({ followUpBody: body, updatedAt: now })
            .where(and(eq(schema.applications.id, id), eq(schema.applications.userId, userId)));
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: body
              ? 'application.follow_up_draft_used'
              : 'application.follow_up_template_used',
            outcome: 'success',
            targetType: 'application',
            targetId: id,
            requestId: request.id,
            metadata: {},
          });
          return view(tx, userId, id, now);
        });
      },
    );
  };
}

import {
  coachDocumentSchema,
  coachMessageInputSchema,
  coachViewSchema,
  QUEUES,
} from '@job4me/contracts';
import {
  and,
  desc,
  eq,
  gte,
  recordAudit,
  schema,
  sql,
  type Transaction,
  withUser,
} from '@job4me/db';
import { currentPlan, dayStart } from '@job4me/plans';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AppDeps } from '../../context';
import { HttpError } from '../../errors';
import { clock } from '../auth/clock';
import { requireSession } from '../auth/guards';

// The Premium coach (phase 6 plan, section 7; ADR 0027). The API never calls Claude: it keeps the
// conversation, queues each reply for the worker, and checks the plan, the length of a message,
// the daily limit and one reply at a time. The content is never logged.

export function coachRoutes(deps: AppDeps): FastifyPluginAsyncZod {
  const settings = deps.config.settings;
  const limits = settings.ai.coach;
  const messages = schema.coachMessages;

  /** A reply still waiting after the configured delay is given up: it no longer blocks. */
  const stale = (row: { status: string; updatedAt: Date }, now: Date) =>
    (row.status === 'queued' || row.status === 'running') &&
    row.updatedAt.getTime() < now.getTime() - limits.staleAfterMs;

  async function usedToday(tx: Transaction, userId: string, now: Date) {
    const [row] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(messages)
      .where(
        and(
          eq(messages.userId, userId),
          eq(messages.author, 'user'),
          gte(messages.createdAt, dayStart(now, settings.plans.timeZone)),
        ),
      );
    return row?.count ?? 0;
  }

  async function view(tx: Transaction, userId: string, now: Date) {
    const plan = await currentPlan(tx, settings, userId);
    const rows = (
      await tx
        .select()
        .from(messages)
        .where(eq(messages.userId, userId))
        .orderBy(desc(messages.createdAt), desc(messages.id))
        .limit(limits.shownMessages)
    ).reverse();
    const shown = rows.map((row) => {
      const late = stale(row, now);
      return {
        id: row.id,
        author: row.author as 'user' | 'coach',
        text: row.text,
        actions: row.actions,
        status: late
          ? ('failed' as const)
          : (row.status as 'queued' | 'running' | 'done' | 'failed'),
        errorCode: late ? 'ai_failed' : row.errorCode,
        createdAt: row.createdAt.toISOString(),
      };
    });
    const [note] = await tx
      .select()
      .from(schema.coachDocuments)
      .where(
        and(
          eq(schema.coachDocuments.userId, userId),
          eq(schema.coachDocuments.kind, 'strategy_note'),
          eq(schema.coachDocuments.status, 'done'),
        ),
      )
      .orderBy(desc(schema.coachDocuments.createdAt))
      .limit(1);
    return {
      allowed: plan.features.coach,
      messages: shown,
      strategy: note
        ? coachDocumentSchema.parse({
            id: note.id,
            kind: note.kind,
            applicationId: null,
            status: note.status,
            errorCode: note.errorCode,
            content: note.content,
            createdAt: note.createdAt.toISOString(),
          })
        : null,
      pending: shown.some((message) => message.status === 'queued' || message.status === 'running'),
      limits: {
        messageChars: limits.messageChars,
        messagesPerDay: limits.messagesPerDay,
        usedToday: await usedToday(tx, userId, now),
      },
    };
  }

  return async (app) => {
    app.get('/api/coach', { schema: { response: { 200: coachViewSchema } } }, async (request) => {
      const { userId } = requireSession(request);
      return withUser(deps.db, userId, (tx) => view(tx, userId, clock(deps)()));
    });

    app.post(
      '/api/coach/messages',
      { schema: { body: coachMessageInputSchema, response: { 200: coachViewSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        if (!deps.queue) throw new HttpError(503, 'internal_error');
        const queue = deps.queue;
        const now = clock(deps)();
        const text = request.body.text;
        if (text.length > limits.messageChars) throw new HttpError(400, 'validation_error');
        const queued = await withUser(deps.db, userId, async (tx) => {
          // One message at a time per account: two clicks never queue two replies.
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`coach:${userId}`}, 0))`,
          );
          const plan = await currentPlan(tx, settings, userId);
          if (!plan.features.coach) throw new HttpError(403, 'plan_required');
          if ((await usedToday(tx, userId, now)) >= limits.messagesPerDay) {
            throw new HttpError(429, 'coach_daily_limit');
          }
          const waiting = await tx
            .select({ status: messages.status, updatedAt: messages.updatedAt })
            .from(messages)
            .where(
              and(
                eq(messages.userId, userId),
                eq(messages.author, 'coach'),
                sql`${messages.status} in ('queued', 'running')`,
              ),
            );
          if (waiting.some((row) => !stale(row, now))) throw new HttpError(409, 'coach_busy');
          await tx.insert(messages).values({
            userId,
            author: 'user',
            text,
            status: 'done',
            createdAt: now,
            updatedAt: now,
          });
          // The reply comes after the message, an instant later: the history keeps their order.
          const after = new Date(now.getTime() + 1);
          const [reply] = await tx
            .insert(messages)
            .values({
              userId,
              author: 'coach',
              status: 'queued',
              createdAt: after,
              updatedAt: after,
            })
            .returning({ id: messages.id });
          return reply!.id;
        });
        await queue.send(QUEUES.coachReply, { userId, messageId: queued });
        return withUser(deps.db, userId, (tx) => view(tx, userId, now));
      },
    );

    // Mehdi's right: the whole conversation erased in one gesture (ADR 0027).
    app.delete(
      '/api/coach/messages',
      { schema: { response: { 200: coachViewSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        const now = clock(deps)();
        return withUser(deps.db, userId, async (tx) => {
          const erased = await tx
            .delete(messages)
            .where(eq(messages.userId, userId))
            .returning({ id: messages.id });
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'coach.cleared',
            outcome: 'success',
            targetType: 'coach_message',
            requestId: request.id,
            metadata: { messages: erased.length },
          });
          return view(tx, userId, now);
        });
      },
    );
  };
}

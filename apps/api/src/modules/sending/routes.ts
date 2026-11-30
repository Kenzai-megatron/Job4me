import { sendRulesSchema, sendRulesViewSchema, weeklySummarySchema } from '@job4me/contracts';
import { and, eq, recordAudit, schema, withUser } from '@job4me/db';
import { currentPlan, limitOf, weekStart } from '@job4me/plans';
import { mailsSentSince, rulesOf, weeklySummary, writeRules } from '@job4me/sending';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AppDeps } from '../../context';
import { HttpError } from '../../errors';
import { clock } from '../auth/clock';
import { requireRecentAuth, requireSession } from '../auth/guards';

// Settings > Envois (phase 5 plan, section 9; ADR 0024): Mehdi's rules, changed only after a fresh
// identity check, and the stop button, one gesture, which only a fresh check lifts.

export function sendingRoutes(deps: AppDeps): FastifyPluginAsyncZod {
  const settings = deps.config.settings;
  const view = async (userId: string) =>
    withUser(deps.db, userId, async (tx) => {
      const rules = await rulesOf(tx, userId, settings);
      const { stoppedAt, suspendedAt, ...values } = rules;
      const now = clock(deps)();
      return {
        rules: values,
        bounds: {
          ...settings.sending.bounds,
          excludedKeywords: settings.sending.maxExcludedKeywords,
        },
        weeklyQuota: limitOf(await currentPlan(tx, settings, userId), 'mail'),
        sentThisWeek: await mailsSentSince(tx, userId, weekStart(now, settings.plans.timeZone)),
        stoppedAt: stoppedAt?.toISOString() ?? null,
        suspendedAt: suspendedAt?.toISOString() ?? null,
      };
    });

  return async (app) => {
    // The summary of the week on the home page (ADR 0025).
    app.get(
      '/api/summary',
      { schema: { response: { 200: weeklySummarySchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        return withUser(deps.db, userId, (tx) =>
          weeklySummary(tx, userId, settings, clock(deps)()),
        );
      },
    );

    app.get(
      '/api/send-rules',
      { schema: { response: { 200: sendRulesViewSchema } } },
      async (request) => view(requireSession(request).userId),
    );

    app.put(
      '/api/send-rules',
      { schema: { body: sendRulesSchema, response: { 200: sendRulesViewSchema } } },
      async (request) => {
        const { userId } = requireRecentAuth(request, deps);
        const values = request.body;
        const { bounds } = settings.sending;
        const outside = (['minScore', 'cancelDelayMinutes', 'companyIntervalDays'] as const).filter(
          (name) => values[name] < bounds[name].min || values[name] > bounds[name].max,
        );
        if (
          outside.length > 0 ||
          values.windowStartHour >= values.windowEndHour ||
          values.excludedKeywords.length > settings.sending.maxExcludedKeywords
        ) {
          throw new HttpError(400, 'validation_error');
        }
        const now = clock(deps)();
        await withUser(deps.db, userId, async (tx) => {
          const before = await rulesOf(tx, userId, settings);
          await writeRules(
            tx,
            userId,
            settings,
            { ...values, windowDays: [...new Set(values.windowDays)].sort() },
            now,
          );
          // Out of test mode, a mail approved to reach Mehdi's own address would reach the
          // employer: every scheduled mail and follow-up goes back to his approval (review of
          // phase 5, finding 1).
          if (before.testMode && !values.testMode) {
            const held = { heldAt: now, heldReasons: [{ name: 'test_mode_off' as const }] };
            const pulled = await tx
              .update(schema.applications)
              .set({
                status: 'awaiting_approval',
                scheduledAt: null,
                approvedAt: null,
                ...held,
                updatedAt: now,
              })
              .where(
                and(
                  eq(schema.applications.userId, userId),
                  eq(schema.applications.status, 'scheduled'),
                ),
              )
              .returning({ id: schema.applications.id });
            for (const { id } of pulled) {
              await tx.insert(schema.applicationEvents).values({
                userId,
                applicationId: id,
                fromStatus: 'scheduled',
                toStatus: 'awaiting_approval',
                actor: 'rule',
              });
            }
            await tx
              .update(schema.applications)
              .set({
                followUpStatus: 'proposed',
                followUpScheduledAt: null,
                ...held,
                updatedAt: now,
              })
              .where(
                and(
                  eq(schema.applications.userId, userId),
                  eq(schema.applications.followUpStatus, 'scheduled'),
                ),
              );
          }
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'sending.rules_changed',
            outcome: 'success',
            requestId: request.id,
            metadata: {
              automatic: values.automatic,
              testMode: values.testMode,
              minScore: values.minScore,
              cancelDelayMinutes: values.cancelDelayMinutes,
              companyIntervalDays: values.companyIntervalDays,
              keywords: values.excludedKeywords.length,
              automaticChanged: before.automatic !== values.automatic,
              testModeChanged: before.testMode !== values.testMode,
            },
          });
        });
        return view(userId);
      },
    );

    // The stop button: one gesture, no identity check, so it is always within reach.
    app.post(
      '/api/sending/stop',
      { schema: { response: { 200: sendRulesViewSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        const now = clock(deps)();
        await withUser(deps.db, userId, async (tx) => {
          const current = await rulesOf(tx, userId, settings);
          if (current.stoppedAt) return;
          await writeRules(tx, userId, settings, { stoppedAt: now }, now);
          // Every scheduled mail goes back to Mehdi's approval, with the reason.
          const pulled = await tx
            .update(schema.applications)
            .set({
              status: 'awaiting_approval',
              scheduledAt: null,
              approvedAt: null,
              heldAt: now,
              heldReasons: [{ name: 'stopped' }],
              updatedAt: now,
            })
            .where(
              and(
                eq(schema.applications.userId, userId),
                eq(schema.applications.status, 'scheduled'),
              ),
            )
            .returning({ id: schema.applications.id });
          await tx
            .update(schema.applications)
            .set({
              followUpStatus: 'proposed',
              followUpScheduledAt: null,
              heldAt: now,
              heldReasons: [{ name: 'stopped' }],
              updatedAt: now,
            })
            .where(
              and(
                eq(schema.applications.userId, userId),
                eq(schema.applications.followUpStatus, 'scheduled'),
              ),
            );
          for (const { id } of pulled) {
            await tx.insert(schema.applicationEvents).values({
              userId,
              applicationId: id,
              fromStatus: 'scheduled',
              toStatus: 'awaiting_approval',
              actor: 'user',
            });
          }
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'sending.stopped',
            outcome: 'success',
            requestId: request.id,
          });
        });
        return view(userId);
      },
    );

    // Sending again lifts the stop and a suspension: a fresh identity check first.
    app.post(
      '/api/sending/resume',
      { schema: { response: { 200: sendRulesViewSchema } } },
      async (request) => {
        const { userId } = requireRecentAuth(request, deps);
        const now = clock(deps)();
        await withUser(deps.db, userId, async (tx) => {
          await writeRules(tx, userId, settings, { stoppedAt: null, suspendedAt: null }, now);
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: userId,
            action: 'sending.resumed',
            outcome: 'success',
            requestId: request.id,
          });
        });
        return view(userId);
      },
    );
  };
}

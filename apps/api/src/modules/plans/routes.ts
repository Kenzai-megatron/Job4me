import {
  planNames,
  type QuotaKind,
  quotaKinds,
  subscriptionChangeSchema,
  subscriptionViewSchema,
  usageCostsSchema,
  usageViewSchema,
} from '@job4me/contracts';
import { withUser } from '@job4me/db';
import {
  aiSpend,
  changePlan,
  currentPlan,
  eurOf,
  limitOf,
  nextWeekStart,
  PlanError,
  planHistory,
  planOf,
  subscriptionOf,
  unitsUsed,
  weeklyCosts,
  weekStart,
} from '@job4me/plans';
import { mailsSentSince } from '@job4me/sending';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AppDeps } from '../../context';
import { HttpError } from '../../errors';
import { clock } from '../auth/clock';
import { requireRecentAuth, requireSession } from '../auth/guards';

// Settings > Abonnement (phase 6 plan, sections 3 and 10; ADR 0026): the plan in force, the plans
// of the configuration, the change of plan paid by a simulated payment, and the week's quotas.

export function planRoutes(deps: AppDeps): FastifyPluginAsyncZod {
  const settings = deps.config.settings;
  const view = (userId: string) =>
    withUser(deps.db, userId, async (tx) => {
      const subscription = await subscriptionOf(tx, settings, userId);
      return {
        plan: subscription.plan,
        since: subscription.since?.toISOString() ?? null,
        simulatedPayment: settings.plans.simulatedPayment,
        plans: planNames.map((name) => planOf(settings, name)),
        history: (await planHistory(tx, userId)).map((event) => ({
          ...event,
          at: event.at.toISOString(),
        })),
      };
    });

  return async (app) => {
    app.get(
      '/api/subscription',
      { schema: { response: { 200: subscriptionViewSchema } } },
      async (request) => view(requireSession(request).userId),
    );

    // A fresh identity check, as for the sending rules: the plan sets what Job4me may spend.
    app.put(
      '/api/subscription',
      { schema: { body: subscriptionChangeSchema, response: { 200: subscriptionViewSchema } } },
      async (request) => {
        const { userId } = requireRecentAuth(request, deps);
        try {
          await withUser(deps.db, userId, (tx) =>
            changePlan(tx, settings, userId, request.body.plan, {
              now: clock(deps)(),
              requestId: request.id,
            }),
          );
        } catch (error) {
          if (error instanceof PlanError) throw new HttpError(409, error.code);
          throw error;
        }
        return view(userId);
      },
    );

    // The real cost of each week, by usage, and Basic on the same week (decision D3).
    app.get(
      '/api/usage/costs',
      { schema: { response: { 200: usageCostsSchema } } },
      async (request) => {
        const { userId } = requireSession(request);
        const weeks = await withUser(deps.db, userId, (tx) =>
          weeklyCosts(tx, settings, userId, settings.plans.costWeeks, clock(deps)()),
        );
        return {
          weeks: weeks.map((week) => ({ ...week, weekStart: week.weekStart.toISOString() })),
        };
      },
    );

    app.get('/api/usage', { schema: { response: { 200: usageViewSchema } } }, async (request) => {
      const { userId } = requireSession(request);
      const now = clock(deps)();
      return withUser(deps.db, userId, async (tx) => {
        const plan = await currentPlan(tx, settings, userId);
        const start = weekStart(now, settings.plans.timeZone);
        const used: Record<QuotaKind, number> = {
          proposed_offer: await unitsUsed(tx, settings, userId, 'proposed_offer', now),
          dossier: await unitsUsed(tx, settings, userId, 'dossier', now),
          mail: await mailsSentSince(tx, userId, start),
          ai_scored_offer: await unitsUsed(tx, settings, userId, 'ai_scored_offer', now),
        };
        const spend = await aiSpend(tx, settings, userId, now);
        return {
          plan: plan.name,
          weekStart: start.toISOString(),
          nextReset: nextWeekStart(now, settings.plans.timeZone).toISOString(),
          quotas: quotaKinds.map((kind) => ({
            kind,
            used: used[kind],
            limit: limitOf(plan, kind),
          })),
          // The AI spending (ADR 0026): the week against the plan, the month against the global cap.
          ai: {
            weekEur: eurOf(settings, spend.weekUsd),
            weeklyCapEur: plan.aiWeeklyCapEur,
            monthEur: eurOf(settings, spend.monthUsd),
            monthlyCapEur: settings.ai.caps.globalMonthlyEur,
          },
        };
      });
    });
  };
}

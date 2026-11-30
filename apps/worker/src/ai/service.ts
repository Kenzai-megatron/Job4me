import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import type { Settings } from '@job4me/config';
import type { AiCallStatus, AiErrorCode, AiUsage, PlanName } from '@job4me/contracts';
import { and, type Database, eq, gt, gte, lte, schema, sql, withUser } from '@job4me/db';
import type { Logger } from '@job4me/logger';
import { capsInUsd, currentPlan, monthStart, weekStart } from '@job4me/plans';
import type { z } from 'zod';
import { costOf, type ModelUsage, sumTokens, worstCase } from './costs';

// The only Claude client (ADR 0009), in the worker. Before each call: its worst case reserved
// under the caps of the plan and of the installation (ADR 0026); after it: one ai_call row with
// tokens, cost and plan, never the prompt or the answer. No tool is given to the model: it can
// only answer in the schema.

type Effort = Settings['ai']['cvStructuring']['effort'];

export interface AiTask<T> {
  usage: AiUsage;
  userId: string;
  model: string;
  maxTokens: number;
  effort: Effort;
  /** Server-side fallback when the model declines (Claude Sonnet 5.5 only). */
  fallbacks: boolean;
  /** Stable instructions: cached between calls. */
  system: string;
  /**
   * Data that changes rarely, such as the coach's reading file (ADR 0027): sent after the
   * instructions and cached with them, between its tags.
   */
  context?: string;
  /** The data, already wrapped in its tags. */
  user: string;
  schema: z.ZodType<T>;
}

export type AiResult<T> = { ok: true; value: T } | { ok: false; error: AiErrorCode };

export interface AiService {
  readonly enabled: boolean;
  run<T>(task: AiTask<T>): Promise<AiResult<T>>;
}

export interface AiDeps {
  db: Database;
  settings: Settings;
  logger: Logger;
  /** Absent or empty: the AI is off (development, CI, a machine without a key). */
  apiKey: string | undefined;
  /** Tests replace the transport; nothing else may (no other base URL, no proxy). */
  fetch?: typeof fetch;
}

const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/** The worst case reserved for a call under way, and the plan it is checked against. */
interface Hold {
  id: string;
  plan: PlanName;
}

/** Token counts per model: the iterations when a fallback ran, else the whole response. */
function usagesOf(message: Anthropic.Beta.BetaMessage, requested: string): ModelUsage[] {
  const usage = message.usage;
  const iterations = (usage.iterations ?? []).filter(
    (
      entry,
    ): entry is
      Anthropic.Beta.BetaMessageIterationUsage | Anthropic.Beta.BetaFallbackMessageIterationUsage =>
      entry.type === 'message' || entry.type === 'fallback_message',
  );
  if (iterations.length > 0) {
    return iterations.map((entry) => ({
      model: entry.model ?? requested,
      input: entry.input_tokens,
      output: entry.output_tokens,
      cacheRead: entry.cache_read_input_tokens,
      cacheWrite: entry.cache_creation_input_tokens,
    }));
  }
  return [
    {
      model: message.model,
      input: usage.input_tokens,
      output: usage.output_tokens,
      cacheRead: usage.cache_read_input_tokens ?? 0,
      cacheWrite: usage.cache_creation_input_tokens ?? 0,
    },
  ];
}

/** The JSON answer: the last text block, after any switch to a fallback model. */
function answerOf(message: Anthropic.Beta.BetaMessage): string | null {
  const texts = message.content.filter(
    (block): block is Anthropic.Beta.BetaTextBlock => block.type === 'text',
  );
  return texts.at(-1)?.text ?? null;
}

export function createAiService(deps: AiDeps): AiService {
  const settings = deps.settings.ai;
  const timeZone = deps.settings.plans.timeZone;
  /** A reservation outlives its call at most by this: every attempt of the SDK, then a minute. */
  const holdMs = settings.timeoutMs * (settings.maxRetries + 1) + 60_000;
  const client = deps.apiKey
    ? new Anthropic({
        apiKey: deps.apiKey,
        timeout: settings.timeoutMs,
        maxRetries: settings.maxRetries,
        // The SDK's own logs could carry request details: ours say what is needed.
        logLevel: 'off',
        ...(deps.fetch ? { fetch: deps.fetch } : {}),
      })
    : null;

  /**
   * One ai_call row, with the plan in force; the reservation of the call, when there is one,
   * goes in the same transaction: the real cost takes its place.
   */
  async function record(
    task: AiTask<unknown>,
    status: AiCallStatus,
    details: {
      usages?: ModelUsage[];
      requestId?: string | null;
      durationMs?: number;
      hold?: Hold;
    } = {},
  ) {
    const usages = details.usages ?? [];
    const tokens = sumTokens(usages);
    const costUsd = costOf(settings, usages);
    await withUser(deps.db, task.userId, async (tx) => {
      const plan = details.hold?.plan ?? (await currentPlan(tx, deps.settings, task.userId)).name;
      await tx.insert(schema.aiCalls).values({
        userId: task.userId,
        usage: task.usage,
        model: usages.at(-1)?.model ?? task.model,
        status,
        inputTokens: tokens.input,
        outputTokens: tokens.output,
        cacheReadTokens: tokens.cacheRead,
        cacheWriteTokens: tokens.cacheWrite,
        costUsd,
        requestId: details.requestId ?? null,
        durationMs: details.durationMs ?? null,
        plan,
      });
      if (details.hold) {
        await tx
          .delete(schema.aiBudgetHolds)
          .where(
            and(
              eq(schema.aiBudgetHolds.id, details.hold.id),
              eq(schema.aiBudgetHolds.userId, task.userId),
            ),
          );
      }
    });
    deps.logger.info(
      { usage: task.usage, status, costUsd, ...tokens, durationMs: details.durationMs },
      'ai call',
    );
  }

  /**
   * Reserves the worst case of the call (ADR 0026), or refuses it: the week of the account, its
   * reservations under way and this worst case stay under the cap of its plan; the month of every
   * account, reservations included, under the global cap. One reservation at a time for the whole
   * installation: two calls at once never cross a cap together.
   */
  async function reserve(task: AiTask<unknown>): Promise<Hold | null> {
    const estimate = worstCase(settings, {
      model: task.model,
      inputChars: task.system.length + (task.context?.length ?? 0) + task.user.length,
      maxTokens: task.maxTokens,
      fallback: task.fallbacks,
    });
    return withUser(deps.db, task.userId, async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('ai_budget', 0))`);
      const now = new Date();
      const plan = await currentPlan(tx, deps.settings, task.userId);
      const caps = capsInUsd(deps.settings, plan);
      const [week] = await tx
        .select({ spent: sql<number>`coalesce(sum(${schema.aiCalls.costUsd}), 0)::float8` })
        .from(schema.aiCalls)
        .where(
          and(
            eq(schema.aiCalls.userId, task.userId),
            gte(schema.aiCalls.createdAt, weekStart(now, timeZone)),
          ),
        );
      const [held] = await tx
        .select({
          amount: sql<number>`coalesce(sum(${schema.aiBudgetHolds.amountUsd}), 0)::float8`,
        })
        .from(schema.aiBudgetHolds)
        .where(
          and(
            eq(schema.aiBudgetHolds.userId, task.userId),
            gt(schema.aiBudgetHolds.expiresAt, now),
          ),
        );
      const global = await tx.execute<{ total: number }>(
        sql`select ai_spend_since(${monthStart(now, timeZone)}) as total`,
      );
      const mine = (week?.spent ?? 0) + (held?.amount ?? 0) + estimate;
      const everyone = Number(global.rows[0]?.total ?? 0) + estimate;
      if (mine > caps.weekly || everyone > caps.monthly) return null;
      // A reservation left by a crash expires; the expired ones of the account go now.
      await tx
        .delete(schema.aiBudgetHolds)
        .where(
          and(
            eq(schema.aiBudgetHolds.userId, task.userId),
            lte(schema.aiBudgetHolds.expiresAt, now),
          ),
        );
      const [row] = await tx
        .insert(schema.aiBudgetHolds)
        .values({
          userId: task.userId,
          usage: task.usage,
          amountUsd: estimate,
          expiresAt: new Date(now.getTime() + holdMs),
        })
        .returning({ id: schema.aiBudgetHolds.id });
      return { id: row!.id, plan: plan.name };
    });
  }

  async function run<T>(task: AiTask<T>): Promise<AiResult<T>> {
    if (!client) {
      await record(task, 'disabled');
      return { ok: false, error: 'ai_disabled' };
    }
    const format = zodOutputFormat(task.schema as z.ZodType);
    // An invalid answer gets a second try, then the step fails with a clear message.
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      const hold = await reserve(task);
      if (!hold) {
        await record(task, 'blocked');
        return { ok: false, error: 'ai_cap_reached' };
      }
      const started = Date.now();
      let message: Anthropic.Beta.BetaMessage;
      let requestId: string | null;
      try {
        const response = await client.beta.messages
          .create({
            model: task.model,
            max_tokens: task.maxTokens,
            system: [
              { type: 'text', text: task.system, cache_control: { type: 'ephemeral' } },
              ...(task.context
                ? [
                    {
                      type: 'text' as const,
                      text: task.context,
                      cache_control: { type: 'ephemeral' as const },
                    },
                  ]
                : []),
            ],
            messages: [{ role: 'user', content: task.user }],
            output_config: {
              effort: task.effort,
              format: { type: 'json_schema', schema: format.schema },
            },
            ...(task.fallbacks ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
          })
          .withResponse();
        message = response.data;
        requestId = response.request_id ?? null;
      } catch (error) {
        const failedId = error instanceof Anthropic.APIError ? (error.requestID ?? null) : null;
        const status: unknown = error instanceof Anthropic.APIError ? error.status : undefined;
        const httpStatus = typeof status === 'number' ? status : undefined;
        deps.logger.warn({ usage: task.usage, httpStatus, requestId: failedId }, 'ai call failed');
        await record(task, 'failed', {
          requestId: failedId,
          durationMs: Date.now() - started,
          hold,
        });
        return { ok: false, error: 'ai_failed' };
      }
      const details = {
        usages: usagesOf(message, task.model),
        requestId,
        durationMs: Date.now() - started,
        hold,
      };
      if (message.stop_reason === 'refusal') {
        await record(task, 'refused', details);
        return { ok: false, error: 'ai_refused' };
      }
      const parsed = (() => {
        const answer = answerOf(message);
        if (message.stop_reason === 'max_tokens' || answer === null) return null;
        try {
          const result = task.schema.safeParse(JSON.parse(answer));
          return result.success ? result : null;
        } catch {
          return null;
        }
      })();
      if (parsed) {
        await record(task, 'succeeded', details);
        return { ok: true, value: parsed.data };
      }
      await record(task, 'invalid_output', details);
    }
    return { ok: false, error: 'ai_invalid_output' };
  }

  return { enabled: client !== null, run };
}

/** What has been spent, for the Settings > AI screen and the tests. */
export async function spentSince(db: Database, userId: string, since: Date): Promise<number> {
  const [row] = await withUser(db, userId, (tx) =>
    tx
      .select({ total: sql<number>`coalesce(sum(${schema.aiCalls.costUsd}), 0)::float8` })
      .from(schema.aiCalls)
      .where(and(eq(schema.aiCalls.userId, userId), gte(schema.aiCalls.createdAt, since))),
  );
  return row?.total ?? 0;
}

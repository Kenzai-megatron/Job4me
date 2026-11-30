import type { CoachView } from '@job4me/contracts';
import { and, eq, schema, withUser } from '@job4me/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from './testing/app';
import { signedInBrowser } from './testing/session';

// The Premium coach from the API side (phase 6 plan, lot 4; ADR 0027): the conversation kept, each
// reply queued for the worker, and the gates: the plan, the length, the daily limit, one reply at
// a time. The API never calls Claude.

let ctx: Awaited<ReturnType<typeof createTestApp>>;
// The clock follows the real one: enrollment links are issued at the real time.
let now = new Date();
const queued: Array<{ name: string; data: Record<string, unknown> }> = [];

beforeAll(async () => {
  ctx = await createTestApp({
    now: () => now,
    queue: {
      send: (name: string, data: Record<string, unknown>) => {
        queued.push({ name, data });
        return Promise.resolve('job');
      },
    },
  });
});

beforeEach(() => {
  now = new Date();
});

afterAll(async () => {
  await ctx?.close();
});

/** The worker's part: the reply written. */
async function answer(userId: string, id: string, text: string) {
  await withUser(ctx.deps.db, userId, (tx) =>
    tx
      .update(schema.coachMessages)
      .set({ status: 'done', text })
      .where(and(eq(schema.coachMessages.id, id), eq(schema.coachMessages.userId, userId))),
  );
}

describe('the coach', () => {
  it('keeps the conversation and queues one reply at a time', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'coach');
    const empty = (await browser.get('/api/coach')).json<CoachView>();
    expect(empty).toMatchObject({ allowed: true, messages: [], pending: false });
    expect(empty.limits).toEqual({ messageChars: 2000, messagesPerDay: 40, usedToday: 0 });

    const sent = await browser.post('/api/coach/messages', { text: 'Quelle offre viser ?' });
    expect(sent.statusCode).toBe(200);
    const view = sent.json<CoachView>();
    expect(view.pending).toBe(true);
    expect(view.limits.usedToday).toBe(1);
    expect(view.messages.map((message) => [message.author, message.status, message.text])).toEqual([
      ['user', 'done', 'Quelle offre viser ?'],
      ['coach', 'queued', ''],
    ]);
    const reply = view.messages[1]!;
    expect(queued.at(-1)).toEqual({ name: 'coach_reply', data: { userId, messageId: reply.id } });

    // One reply at a time.
    const busy = await browser.post('/api/coach/messages', { text: 'Et encore ?' });
    expect(busy.statusCode).toBe(409);
    expect(busy.json()).toMatchObject({ error: 'coach_busy' });

    await answer(userId, reply.id, 'Visez « Comptable senior ».');
    const next = await browser.post('/api/coach/messages', { text: 'Merci, et ensuite ?' });
    expect(next.statusCode).toBe(200);
    expect(next.json<CoachView>().messages).toHaveLength(4);

    // Too long a message is refused.
    const long = await browser.post('/api/coach/messages', { text: 'x'.repeat(2001) });
    expect(long.statusCode).toBe(400);

    // Another account sees nothing of it.
    const other = await signedInBrowser(ctx, 'coach-other');
    expect((await other.browser.get('/api/coach')).json<CoachView>().messages).toEqual([]);
  });

  it('gives up a reply that never came, and stops at the daily limit', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'coach-limits');
    const first = (
      await browser.post('/api/coach/messages', { text: 'Bonjour' })
    ).json<CoachView>();
    // The worker stopped: past the delay, the reply is failed and no longer blocks.
    now = new Date(now.getTime() + ctx.deps.config.settings.ai.coach.staleAfterMs + 1000);
    const late = (await browser.get('/api/coach')).json<CoachView>();
    expect(late.pending).toBe(false);
    expect(late.messages[1]).toMatchObject({ status: 'failed', errorCode: 'ai_failed' });
    expect(late.messages[1]!.id).toBe(first.messages[1]!.id);

    const coach = ctx.deps.config.settings.ai.coach;
    const before = coach.messagesPerDay;
    coach.messagesPerDay = 2;
    try {
      const second = await browser.post('/api/coach/messages', { text: 'Encore' });
      expect(second.statusCode).toBe(200);
      await answer(userId, second.json<CoachView>().messages.at(-1)!.id, 'Réponse');
      const over = await browser.post('/api/coach/messages', { text: 'Une de trop' });
      expect(over.statusCode).toBe(429);
      expect(over.json()).toMatchObject({ error: 'coach_daily_limit' });
    } finally {
      coach.messagesPerDay = before;
    }
  });

  it('is for Premium, and erased in one gesture', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'coach-plan');
    const sent = (await browser.post('/api/coach/messages', { text: 'Bonjour' })).json<CoachView>();
    await answer(userId, sent.messages[1]!.id, 'Bonjour !');

    await browser.send('PUT', '/api/subscription', { plan: 'basic' });
    expect((await browser.get('/api/coach')).json<CoachView>().allowed).toBe(false);
    const refused = await browser.post('/api/coach/messages', { text: 'Encore là ?' });
    expect(refused.statusCode).toBe(403);
    expect(refused.json()).toMatchObject({ error: 'plan_required' });

    const cleared = await browser.send('DELETE', '/api/coach/messages');
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json<CoachView>().messages).toEqual([]);
    const audit = await ctx.deps.db.select().from(schema.auditLog);
    expect(
      audit.some(
        (entry) =>
          entry.actorUserId === userId &&
          entry.action === 'coach.cleared' &&
          (entry.metadata as { messages?: number }).messages === 2,
      ),
    ).toBe(true);
    // The content of the conversation never reaches the audit log.
    expect(JSON.stringify(audit)).not.toContain('Bonjour !');
  });
});

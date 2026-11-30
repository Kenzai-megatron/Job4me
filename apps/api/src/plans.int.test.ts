import type {
  Dossier,
  ManualOfferResponse,
  SendRulesView,
  SubscriptionView,
  UsageCosts,
  UsageView,
  WeeklySummary,
} from '@job4me/contracts';
import { and, eq, schema, withUser } from '@job4me/db';
import { consume, weekStart } from '@job4me/plans';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from './testing/app';
import { signedInBrowser } from './testing/session';

// The plans Basic and Premium and their weekly quotas (phase 6 plan, lot 1; ADR 0026).
// Fictitious employers only.

let ctx: Awaited<ReturnType<typeof createTestApp>>;
// The clock follows the real one: enrollment links are issued at the real time.
let now = new Date();

beforeAll(async () => {
  ctx = await createTestApp({ now: () => now, queue: { send: () => Promise.resolve('job') } });
});

beforeEach(() => {
  now = new Date();
});

afterAll(async () => {
  await ctx?.close();
});

type Browser = Awaited<ReturnType<typeof signedInBrowser>>['browser'];

/** A target job, then an offer added by hand. */
async function offerFor(browser: Browser, userId: string, title: string) {
  const jobs = await withUser(ctx.deps.db, userId, (tx) =>
    tx.select().from(schema.targetJobs).where(eq(schema.targetJobs.userId, userId)),
  );
  if (jobs.length === 0) {
    await withUser(ctx.deps.db, userId, (tx) =>
      tx.insert(schema.targetJobs).values({ userId, title: 'Comptable', position: 0 }),
    );
  }
  const added = await browser.post('/api/offers', {
    title,
    company: 'Exemple Retail',
    url: `https://example.org/offres/${encodeURIComponent(title)}`,
    text: `${title} chez Exemple Retail. Comptabilité générale, TVA, clôtures mensuelles.`,
  });
  return added.json<ManualOfferResponse>().offer;
}

const late = () =>
  new Date(
    now.getTime() + (ctx.deps.config.settings.auth.session.reauthWindowMinutes + 1) * 60_000,
  );

describe('the plans', () => {
  it('start in Premium, and change by a simulated payment after a fresh check', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'plans');
    const view = (await browser.get('/api/subscription')).json<SubscriptionView>();
    expect(view).toMatchObject({
      plan: 'premium',
      since: null,
      simulatedPayment: true,
      history: [],
    });
    expect(view.plans.map((plan) => plan.name)).toEqual(['basic', 'premium']);
    expect(view.plans[0]).toMatchObject({
      priceEur: 9.99,
      quotas: { proposedOffers: 3, dossiers: 1, mails: 1, aiScoredOffers: 150 },
      aiWeeklyCapEur: 0.5,
      features: { coach: false, roleSuggestions: false },
    });

    const changed = await browser.send('PUT', '/api/subscription', { plan: 'basic' });
    expect(changed.statusCode).toBe(200);
    expect(changed.json<SubscriptionView>()).toMatchObject({
      plan: 'basic',
      history: [{ from: 'premium', to: 'basic', priceEur: 9.99, simulated: true }],
    });
    expect(changed.json<SubscriptionView>().since).not.toBeNull();
    // The same plan again changes nothing; an unknown one is refused.
    const again = await browser.send('PUT', '/api/subscription', { plan: 'basic' });
    expect(again.json<SubscriptionView>().history).toHaveLength(1);
    expect((await browser.send('PUT', '/api/subscription', { plan: 'gold' })).statusCode).toBe(400);

    // Late, the change needs a fresh identity check.
    now = late();
    const stale = await browser.send('PUT', '/api/subscription', { plan: 'premium' });
    expect(stale.statusCode).toBe(403);
    expect(stale.json()).toMatchObject({ error: 'reauth_required' });

    now = new Date();
    const usage = (await browser.get('/api/usage')).json<UsageView>();
    expect(usage.plan).toBe('basic');
    expect(usage.quotas).toEqual([
      { kind: 'proposed_offer', used: 0, limit: 3 },
      { kind: 'dossier', used: 0, limit: 1 },
      { kind: 'mail', used: 0, limit: 1 },
      { kind: 'ai_scored_offer', used: 0, limit: 150 },
    ]);
    // The AI spending against the caps of Basic and of the installation (ADR 0026).
    expect(usage.ai).toMatchObject({ weekEur: 0, weeklyCapEur: 0.5, monthlyCapEur: 15 });
    expect(new Date(usage.nextReset).getTime()).toBeGreaterThan(now.getTime());
    expect(new Date(usage.weekStart).getTime()).toBeLessThanOrEqual(now.getTime());

    const audit = await ctx.deps.db.select().from(schema.auditLog);
    expect(
      audit.some(
        (entry) =>
          entry.actorUserId === userId &&
          entry.action === 'subscription.changed' &&
          (entry.metadata as { simulated?: boolean }).simulated === true,
      ),
    ).toBe(true);

    // Another account keeps its own plan.
    const other = await signedInBrowser(ctx, 'plans-other');
    expect((await other.browser.get('/api/subscription')).json<SubscriptionView>().plan).toBe(
      'premium',
    );
  });

  it('refuse the simulated payment when the configuration closes it', async () => {
    const { browser } = await signedInBrowser(ctx, 'plans-closed');
    const plans = ctx.deps.config.settings.plans;
    plans.simulatedPayment = false;
    try {
      const refused = await browser.send('PUT', '/api/subscription', { plan: 'basic' });
      expect(refused.statusCode).toBe(409);
      expect(refused.json()).toMatchObject({ error: 'payment_unavailable' });
    } finally {
      plans.simulatedPayment = true;
    }
    expect((await browser.get('/api/subscription')).json<SubscriptionView>().plan).toBe('premium');
  });
});

describe('the quota of dossiers', () => {
  it('counts one dossier per offer, and refuses the one over the quota', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'dossier-quota');
    await browser.send('PUT', '/api/subscription', { plan: 'basic' });
    const first = await offerFor(browser, userId, 'Comptable (H/F/X)');
    const second = await offerFor(browser, userId, 'Aide-comptable');

    const made = await browser.post(`/api/offers/${first.id}/dossier`, {});
    expect(made.statusCode).toBe(200);
    // The same offer again returns its dossier, without a second unit.
    const again = await browser.post(`/api/offers/${first.id}/dossier`, {});
    expect(again.json<Dossier>().id).toBe(made.json<Dossier>().id);
    const refused = await browser.post(`/api/offers/${second.id}/dossier`, {});
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'quota_reached' });
    const usage = (await browser.get('/api/usage')).json<UsageView>();
    expect(usage.quotas.find((quota) => quota.kind === 'dossier')).toEqual({
      kind: 'dossier',
      used: 1,
      limit: 1,
    });
    // Nothing was made for the refused offer.
    const dossiers = await withUser(ctx.deps.db, userId, (tx) =>
      tx
        .select()
        .from(schema.dossiers)
        .where(and(eq(schema.dossiers.userId, userId), eq(schema.dossiers.offerId, second.id))),
    );
    expect(dossiers).toHaveLength(0);

    // Back in Premium, the week's unit stays counted: one of ten.
    await browser.send('PUT', '/api/subscription', { plan: 'premium' });
    expect((await browser.post(`/api/offers/${second.id}/dossier`, {})).statusCode).toBe(200);
    const after = (await browser.get('/api/usage')).json<UsageView>();
    expect(after.quotas.find((quota) => quota.kind === 'dossier')).toEqual({
      kind: 'dossier',
      used: 2,
      limit: 10,
    });
  });

  it('never lets requests at once take more than the quota', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'dossier-race');
    await browser.send('PUT', '/api/subscription', { plan: 'basic' });
    const offers: ManualOfferResponse['offer'][] = [];
    for (const title of ['Comptable A', 'Comptable B', 'Comptable C', 'Comptable D']) {
      offers.push(await offerFor(browser, userId, title));
    }
    const answers = await Promise.all(
      offers.map((offer) => browser.post(`/api/offers/${offer.id}/dossier`, {})),
    );
    expect(answers.map((answer) => answer.statusCode).sort()).toEqual([200, 409, 409, 409]);

    // The engine alone, from four transactions at once: one unit, never more.
    const results = await Promise.all(
      ['a', 'b', 'c', 'd'].map((_, index) =>
        withUser(ctx.deps.db, userId, (tx) =>
          consume(tx, ctx.deps.config.settings, userId, 'proposed_offer', offers[index]!.id, now),
        ),
      ),
    );
    expect(results.filter((result) => result.ok)).toHaveLength(3);
    const units = await withUser(ctx.deps.db, userId, (tx) =>
      tx.select().from(schema.quotaUsage).where(eq(schema.quotaUsage.userId, userId)),
    );
    expect(units.filter((unit) => unit.kind === 'dossier')).toHaveLength(1);
    expect(units.filter((unit) => unit.kind === 'proposed_offer')).toHaveLength(3);
    expect(units.every((unit) => unit.plan === 'basic')).toBe(true);
  });

  it('starts again on Monday', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'dossier-week');
    await browser.send('PUT', '/api/subscription', { plan: 'basic' });
    const first = await offerFor(browser, userId, 'Comptable lundi');
    const second = await offerFor(browser, userId, 'Comptable semaine suivante');
    expect((await browser.post(`/api/offers/${first.id}/dossier`, {})).statusCode).toBe(200);
    const usage = (await browser.get('/api/usage')).json<UsageView>();
    // The next week: a new unit, within a quota that started again.
    await withUser(ctx.deps.db, userId, (tx) =>
      consume(
        tx,
        ctx.deps.config.settings,
        userId,
        'dossier',
        second.id,
        new Date(usage.nextReset),
      ),
    ).then((result) => expect(result).toEqual({ ok: true, counted: true }));
  });
});

describe('the quota of mails', () => {
  it('follows the plan', async () => {
    const { browser } = await signedInBrowser(ctx, 'mail-quota');
    expect((await browser.get('/api/send-rules')).json<SendRulesView>().weeklyQuota).toBe(10);
    await browser.send('PUT', '/api/subscription', { plan: 'basic' });
    expect((await browser.get('/api/send-rules')).json<SendRulesView>().weeklyQuota).toBe(1);
    expect((await browser.get('/api/summary')).json<WeeklySummary>().quota).toEqual({
      sent: 0,
      quota: 1,
    });
  });
});

describe('the cost of the plans', () => {
  it('measures each week by usage, and Basic on the same week from its unit costs', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'costs');
    const week = weekStart(now, ctx.deps.config.settings.plans.timeZone);
    await withUser(ctx.deps.db, userId, async (tx) => {
      await tx.insert(schema.aiCalls).values([
        {
          userId,
          usage: 'scoring_quick',
          model: 'claude-haiku-5-5',
          status: 'succeeded',
          costUsd: 0.4,
          plan: 'premium',
        },
        {
          userId,
          usage: 'document_writing',
          model: 'claude-sonnet-5-5',
          status: 'succeeded',
          costUsd: 0.06,
          plan: 'premium',
        },
        {
          userId,
          usage: 'coach_chat',
          model: 'claude-sonnet-5-5',
          status: 'succeeded',
          costUsd: 0.5,
          plan: 'premium',
        },
      ]);
      // 400 offers scored (1/1000 $ each) and 2 dossiers (3 cents each).
      const offers = await tx
        .insert(schema.offers)
        .values(Array.from({ length: 400 }, () => ({ userId })))
        .returning({ id: schema.offers.id });
      await tx.insert(schema.quotaUsage).values(
        offers.map((offer) => ({
          userId,
          kind: 'ai_scored_offer',
          weekStart: week,
          ref: offer.id,
          plan: 'premium',
        })),
      );
      await tx.insert(schema.quotaUsage).values(
        offers.slice(0, 2).map((offer) => ({
          userId,
          kind: 'dossier',
          weekStart: week,
          ref: offer.id,
          plan: 'premium',
        })),
      );
    });
    const costs = (await browser.get('/api/usage/costs')).json<UsageCosts>();
    expect(costs.weeks).toHaveLength(ctx.deps.config.settings.plans.costWeeks);
    const [current] = costs.weeks;
    const rate = ctx.deps.config.settings.ai.eurPerUsd;
    expect(current!.plans).toEqual(['premium']);
    expect(current!.totalEur).toBeCloseTo(0.96 * rate, 6);
    expect(current!.byUsage.map((usage) => usage.usage)).toEqual([
      'coach_chat',
      'scoring_quick',
      'document_writing',
    ]);
    expect(current!.units).toMatchObject({ aiScoredOffers: 400, dossiers: 2 });
    // Basic: 150 offers at 1/1000 $, one dossier at 3 cents, no coach.
    expect(current!.basicEstimateEur).toBeCloseTo((0.15 + 0.03) * rate, 6);
    // The previous weeks are there, empty.
    expect(costs.weeks[1]).toMatchObject({ totalEur: 0, byUsage: [], plans: [] });
  });
});

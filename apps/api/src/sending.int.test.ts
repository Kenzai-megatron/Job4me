import type {
  Application,
  Dossier,
  ManualOfferResponse,
  SendRulesValues,
  SendRulesView,
} from '@job4me/contracts';
import { schema, withUser } from '@job4me/db';
import { inWindow } from '@job4me/sending';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from './testing/app';
import { signedInBrowser } from './testing/session';

// The sending rules and what they say of an application by mail (phase 5 plan, lot 3a;
// ADR 0024). No mail leaves in this lot. Fictitious employers and addresses only.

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

/** A target job, an offer added by hand with its text, its dossier ready, then its application. */
async function applicationFor(browser: Browser, userId: string, text: string, ready = true) {
  await withUser(ctx.deps.db, userId, (tx) =>
    tx.insert(schema.targetJobs).values({ userId, title: 'Comptable', position: 0 }),
  );
  const added = await browser.post('/api/offers', {
    title: 'Comptable (H/F/X)',
    company: 'Exemple Retail',
    url: 'https://example.org/offres/comptable',
    text,
  });
  const { offer } = added.json<ManualOfferResponse>();
  const dossier = (await browser.post(`/api/offers/${offer.id}/dossier`, {})).json<Dossier>();
  if (ready) await browser.post(`/api/dossiers/${dossier.id}/ready`, {});
  return (await browser.post(`/api/dossiers/${dossier.id}/application`, {})).json<Application>();
}

const rulesOf = (view: SendRulesView): SendRulesValues => view.rules;

describe('the sending rules', () => {
  it('start from the configuration, and change only within bounds and after a fresh check', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'rules');
    const view = (await browser.get('/api/send-rules')).json<SendRulesView>();
    expect(view).toMatchObject({
      rules: {
        automatic: false,
        testMode: true,
        minScore: 85,
        windowDays: [1, 2, 3, 4, 5],
        windowStartHour: 8,
        windowEndHour: 18,
        cancelDelayMinutes: 30,
        companyIntervalDays: 90,
        excludedKeywords: [],
        attachDocx: false,
      },
      bounds: { minScore: { min: 80, max: 100 } },
      weeklyQuota: 10,
      sentLast7Days: 0,
      stoppedAt: null,
      suspendedAt: null,
    });

    const changed = { ...rulesOf(view), minScore: 90, excludedKeywords: ['intérim'] };
    const saved = await browser.send('PUT', '/api/send-rules', changed);
    expect(saved.statusCode).toBe(200);
    expect(saved.json<SendRulesView>().rules).toMatchObject({
      minScore: 90,
      excludedKeywords: ['intérim'],
    });
    // Never under 80, and a window that opens before it closes.
    expect(
      (await browser.send('PUT', '/api/send-rules', { ...changed, minScore: 79 })).statusCode,
    ).toBe(400);
    expect(
      (
        await browser.send('PUT', '/api/send-rules', {
          ...changed,
          windowStartHour: 18,
          windowEndHour: 8,
        })
      ).statusCode,
    ).toBe(400);

    now = new Date(
      now.getTime() + (ctx.deps.config.settings.auth.session.reauthWindowMinutes + 1) * 60_000,
    );
    const stale = await browser.send('PUT', '/api/send-rules', { ...changed, automatic: true });
    expect(stale.statusCode).toBe(403);
    expect(stale.json()).toMatchObject({ error: 'reauth_required' });

    // Another account sees its own defaults.
    now = new Date();
    const other = await signedInBrowser(ctx, 'rules-other');
    expect((await other.browser.get('/api/send-rules')).json<SendRulesView>().rules.minScore).toBe(
      85,
    );
    const audit = await ctx.deps.db.select().from(schema.auditLog);
    expect(
      audit.some(
        (entry) => entry.actorUserId === userId && entry.action === 'sending.rules_changed',
      ),
    ).toBe(true);
  });

  it('stop in one gesture; sending again needs a fresh check', async () => {
    const { browser } = await signedInBrowser(ctx, 'stop');
    const stopped = (await browser.post('/api/sending/stop', {})).json<SendRulesView>();
    expect(stopped.stoppedAt).not.toBeNull();
    now = new Date(
      now.getTime() + (ctx.deps.config.settings.auth.session.reauthWindowMinutes + 1) * 60_000,
    );
    // Stopping needs no fresh check, even late.
    expect((await browser.post('/api/sending/stop', {})).statusCode).toBe(200);
    expect((await browser.post('/api/sending/resume', {})).statusCode).toBe(403);
  });
});

describe('an application by mail', () => {
  it("goes by mail to the employer's address found in the offer, and waits for approval", async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'by-mail');
    const application = await applicationFor(
      browser,
      userId,
      'Clôtures mensuelles. Envoyez votre CV à Jobs@Exemple-Retail.be avant le 15 décembre.',
    );
    expect(application).toMatchObject({
      channel: 'mail',
      status: 'awaiting_approval',
      recipient: 'jobs@exemple-retail.be',
      next: ['archived'],
      sending: {
        recipient: {
          address: 'jobs@exemple-retail.be',
          reason: 'company_domain',
          candidates: ['jobs@exemple-retail.be'],
        },
        guards: [],
        automatic: false,
        testMode: true,
      },
    });
    // Scored without AI, an offer added by hand only leaves with Mehdi's approval.
    expect(application.sending?.gates.map((gate) => gate.name)).toEqual(
      expect.arrayContaining(['confidence']),
    );
  });

  it('is held by the guards: stop, excluded employer or keyword, pieces', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'guards');
    const application = await applicationFor(
      browser,
      userId,
      'Mission en intérim. Candidatures : rh@exemple-retail.be',
      false,
    );
    expect(application.status).toBe('to_review');
    const guards = async () =>
      (await browser.get(`/api/applications/${application.id}`))
        .json<Application>()
        .sending?.guards.map((guard) => [guard.name, guard.detail]);
    expect(await guards()).toEqual([['pieces', 'not_ready']]);

    const view = (await browser.get('/api/send-rules')).json<SendRulesView>();
    await browser.send('PUT', '/api/send-rules', { ...view.rules, excludedKeywords: ['INTERIM'] });
    await browser.post('/api/sending/stop', {});
    await withUser(ctx.deps.db, userId, (tx) =>
      tx.insert(schema.excludedCompanies).values({ userId, name: 'Exemple Retail' }),
    );
    expect(await guards()).toEqual([
      ['stopped', undefined],
      ['excluded_company', undefined],
      ['excluded_keyword', 'INTERIM'],
      ['pieces', 'not_ready'],
    ]);
  });

  it('leaves a free mailbox to Mehdi, and changes channel while nothing is on its way', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'channel');
    const application = await applicationFor(
      browser,
      userId,
      'Envoyez votre candidature à recruteur.exemple@gmail.com',
    );
    expect(application.sending?.recipient.reason).toBe('free_mail');
    expect(application.sending?.gates.map((gate) => gate.name)).toContain('recipient_doubt');

    const path = `/api/applications/${application.id}/channel`;
    const bySite = (await browser.post(path, { channel: 'site' })).json<Application>();
    expect(bySite).toMatchObject({ channel: 'site', status: 'ready', sending: null });
    const byMail = (await browser.post(path, { channel: 'mail' })).json<Application>();
    expect(byMail).toMatchObject({ channel: 'mail', status: 'awaiting_approval' });
    expect(byMail.events.map((event) => event.toStatus)).toEqual([
      'awaiting_approval',
      'ready',
      'awaiting_approval',
    ]);
  });

  it('goes through the site when the offer gives no address', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'no-address');
    const application = await applicationFor(browser, userId, 'Postulez sur notre site.');
    expect(application).toMatchObject({ channel: 'site', status: 'ready', recipient: null });
    const refused = await browser.post(`/api/applications/${application.id}/channel`, {
      channel: 'mail',
    });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'no_recipient' });
  });
});

describe('the approval', () => {
  it('schedules after the cancellation delay, in the window; cancellable until it leaves', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'approve');
    const application = await applicationFor(
      browser,
      userId,
      'Envoyez votre CV à jobs@exemple-retail.be',
    );
    const approved = await browser.post(`/api/applications/${application.id}/approve`, {});
    expect(approved.statusCode).toBe(200);
    const scheduled = approved.json<Application>();
    expect(scheduled).toMatchObject({ status: 'scheduled', heldReasons: [] });
    const at = new Date(scheduled.scheduledAt ?? 0);
    expect(at.getTime()).toBeGreaterThanOrEqual(now.getTime() + 30 * 60_000);
    expect(inWindow(at, { days: [1, 2, 3, 4, 5], startHour: 8, endHour: 18 })).toBe(true);
    expect(scheduled.approvedAt).not.toBeNull();

    const cancelled = (
      await browser.post(`/api/applications/${application.id}/cancel`, {})
    ).json<Application>();
    expect(cancelled).toMatchObject({ status: 'awaiting_approval', scheduledAt: null });
    expect(cancelled.events.map((event) => event.toStatus)).toEqual([
      'awaiting_approval',
      'scheduled',
      'awaiting_approval',
    ]);
    // Nothing to cancel any more.
    expect((await browser.post(`/api/applications/${application.id}/cancel`, {})).statusCode).toBe(
      409,
    );
  });

  it('the stop button takes back every scheduled mail, and a guard refuses the approval', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'approve-stop');
    const application = await applicationFor(
      browser,
      userId,
      'Envoyez votre CV à jobs@exemple-retail.be',
    );
    await browser.post(`/api/applications/${application.id}/approve`, {});
    await browser.post('/api/sending/stop', {});
    const held = (await browser.get(`/api/applications/${application.id}`)).json<Application>();
    expect(held).toMatchObject({
      status: 'awaiting_approval',
      scheduledAt: null,
      heldReasons: [{ name: 'stopped' }],
    });
    const refused = await browser.post(`/api/applications/${application.id}/approve`, {});
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'send_blocked' });
  });

  it('only approves a mail waiting for it', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'approve-site');
    const application = await applicationFor(browser, userId, 'Postulez sur notre site.');
    const refused = await browser.post(`/api/applications/${application.id}/approve`, {});
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'status_not_allowed' });
    const other = await signedInBrowser(ctx, 'approve-other');
    expect(
      (await other.browser.post(`/api/applications/${application.id}/approve`, {})).statusCode,
    ).toBe(404);
  });
});

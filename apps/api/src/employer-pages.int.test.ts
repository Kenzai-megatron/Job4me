import type { Connector } from '@job4me/collect';
import type { CollectionPass, EmployerPage, EmployerPagesResponse } from '@job4me/contracts';
import { and, eq, schema, withUser } from '@job4me/db';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './testing/app';
import { signedInBrowser } from './testing/session';

// The career pages Mehdi follows (phase 7 plan, section 10; ADR 0028): added by their address,
// which the API reads and never opens, tested by the worker, switched, removed; for their own
// account only.

const career = (name: 'workday' | 'greenhouse' | 'lever'): Connector => ({
  name,
  access: 'api',
  family: 'fixed_list',
  keywordLevel: 'priority',
  personalUseOnly: true,
  titleFilter: true,
  hosts: [],
  secrets: [],
  employerPages: name,
  run: () => Promise.resolve(),
});

const queued: { name: string; data: Record<string, unknown> }[] = [];
let ctx: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => {
  ctx = await createTestApp({
    queue: {
      send: (name, data) => {
        queued.push({ name, data });
        return Promise.resolve('job');
      },
    },
    connectors: [career('workday'), career('greenhouse'), career('lever')],
  });
});

afterAll(async () => {
  await ctx?.close();
});

afterEach(() => {
  ctx.deps.config.settings.collect.usageMode = 'personal';
  ctx.deps.config.settings.collect.employerPages.max = 30;
});

describe('career pages', () => {
  it('follow a page by its address, read but never opened, and test it at once', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'pages-add');
    const before = queued.length;
    const added = await browser.post('/api/employer-pages', {
      url: 'https://swift.wd3.myworkdayjobs.com/fr-FR/Join-Swift/job/Brussels/Graduate_2026-1',
    });
    expect(added.statusCode).toBe(201);
    expect(added.json<EmployerPage>()).toMatchObject({
      ats: 'workday',
      name: 'Swift',
      board: 'swift',
      instance: 3,
      site: 'Join-Swift',
      url: 'https://swift.wd3.myworkdayjobs.com/Join-Swift',
      enabled: true,
      status: null,
      checkedAt: null,
    });
    // A test pass of the Workday source, for the worker.
    expect(queued.length).toBe(before + 1);
    const [pass] = await withUser(ctx.deps.db, userId, (tx) =>
      tx.select().from(schema.collectionPasses).where(eq(schema.collectionPasses.userId, userId)),
    );
    expect(pass).toMatchObject({ trigger: 'test', sources: ['workday'] });

    const named = await browser.post('/api/employer-pages', {
      url: 'https://job-boards.greenhouse.io/collibra',
      name: 'Collibra Belgique',
    });
    expect(named.json<EmployerPage>()).toMatchObject({
      ats: 'greenhouse',
      name: 'Collibra Belgique',
    });

    const listed = (await browser.get('/api/employer-pages')).json<EmployerPagesResponse>();
    expect(listed.max).toBe(30);
    expect(listed.pages.map((page) => page.board)).toEqual(['swift', 'collibra']);

    const audit = await ctx.deps.db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorUserId, userId),
          eq(schema.auditLog.action, 'employer_page.added'),
        ),
      );
    expect(audit).toHaveLength(2);
    expect(JSON.stringify(audit)).not.toContain('myworkdayjobs');
  });

  it('refuse an address it cannot read, a page already followed, and past the limit', async () => {
    const { browser } = await signedInBrowser(ctx, 'pages-refuse');
    for (const url of [
      'https://evil.example.org/Join-Swift',
      'https://swift.wd3.myworkdayjobs.com.evil.example.org/Join-Swift',
      'https://jobs.lever.co/',
      'javascript:alert(1)',
    ]) {
      const refused = await browser.post('/api/employer-pages', { url });
      expect(refused.statusCode, url).toBe(400);
      expect(refused.json<{ error: string }>().error).toBe('employer_page_invalid');
    }
    expect(
      (await browser.post('/api/employer-pages', { url: 'https://jobs.lever.co/deliverect' }))
        .statusCode,
    ).toBe(201);
    const again = await browser.post('/api/employer-pages', {
      url: 'https://jobs.lever.co/Deliverect/some-job',
    });
    expect(again.statusCode).toBe(409);
    expect(again.json<{ error: string }>().error).toBe('employer_page_exists');

    ctx.deps.config.settings.collect.employerPages.max = 1;
    const over = await browser.post('/api/employer-pages', {
      url: 'https://jobs.lever.co/another',
    });
    expect(over.statusCode).toBe(409);
    expect(over.json<{ error: string }>().error).toBe('employer_page_limit');
  });

  it('switch, rename, test and remove a page, for its own account only', async () => {
    const alice = await signedInBrowser(ctx, 'pages-alice');
    const bob = await signedInBrowser(ctx, 'pages-bob');
    const page = (
      await alice.browser.post('/api/employer-pages', { url: 'https://jobs.lever.co/acme' })
    ).json<EmployerPage>();

    const off = await alice.browser.send('PATCH', `/api/employer-pages/${page.id}`, {
      enabled: false,
      name: 'Acme Belgium',
    });
    expect(off.json<EmployerPage>()).toMatchObject({ enabled: false, name: 'Acme Belgium' });

    // Bob neither sees, changes, tests nor removes it.
    expect(
      (await bob.browser.get('/api/employer-pages')).json<EmployerPagesResponse>().pages,
    ).toEqual([]);
    for (const response of [
      await bob.browser.send('PATCH', `/api/employer-pages/${page.id}`, { enabled: true }),
      await bob.browser.post(`/api/employer-pages/${page.id}/test`),
      await bob.browser.send('DELETE', `/api/employer-pages/${page.id}`),
    ]) {
      expect(response.statusCode).toBe(404);
      expect(response.json<{ error: string }>().error).toBe('employer_page_not_found');
    }

    // What the worker found shows on the list.
    await withUser(ctx.deps.db, alice.userId, (tx) =>
      tx
        .update(schema.employerPages)
        .set({ status: 'ok', readCount: 40, foundCount: 3, checkedAt: new Date() })
        .where(eq(schema.employerPages.id, page.id)),
    );
    const listed = (await alice.browser.get('/api/employer-pages')).json<EmployerPagesResponse>();
    expect(listed.pages[0]).toMatchObject({ status: 'ok', read: 40, found: 3 });

    const tested = await alice.browser.post(`/api/employer-pages/${page.id}/test`);
    expect(tested.statusCode).toBe(200);
    expect(tested.json<CollectionPass>()).toMatchObject({ trigger: 'test', sources: ['lever'] });

    ctx.deps.config.settings.collect.usageMode = 'commercial';
    const locked = await alice.browser.post(`/api/employer-pages/${page.id}/test`);
    expect(locked.statusCode).toBe(409);
    expect(locked.json<{ error: string }>().error).toBe('source_commercial_mode');
    ctx.deps.config.settings.collect.usageMode = 'personal';

    const removed = await alice.browser.send('DELETE', `/api/employer-pages/${page.id}`);
    expect(removed.statusCode).toBe(200);
    expect(
      (await alice.browser.get('/api/employer-pages')).json<EmployerPagesResponse>().pages,
    ).toEqual([]);
  });

  it('need a session', async () => {
    expect((await ctx.app.inject({ method: 'GET', url: '/api/employer-pages' })).statusCode).toBe(
      401,
    );
  });
});

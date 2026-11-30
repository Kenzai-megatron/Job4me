import { type Connector, DEDUP_VERSION, identify } from '@job4me/collect';
import type { KeywordsRelevanceResponse, SourcesResponse } from '@job4me/contracts';
import { eq, schema, type Transaction, withUser } from '@job4me/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './testing/app';
import { signedInBrowser } from './testing/session';

// Relevance by source and keyword (phase 7 plan, section 3; ADR 0028), on two sources of its own.

const connector = (name: string, extra: Partial<Connector> = {}): Connector => ({
  name,
  access: 'api',
  family: 'keywords',
  keywordLevel: 'full',
  personalUseOnly: false,
  titleFilter: false,
  hosts: ['api.example.org'],
  secrets: [],
  run: () => Promise.resolve(),
  ...extra,
});

let ctx: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => {
  ctx = await createTestApp({
    connectors: [
      connector('alpha'),
      connector('pages', { access: 'public_page', personalUseOnly: true }),
    ],
  });
  const source = {
    weekdays: [1, 2, 3, 4, 5, 6, 7],
    pauseMs: 0,
    budgetMs: 60_000,
    retries: 0,
    maxPages: 1,
    cooldownHoursAfterBlock: 0,
    enabledByDefault: true,
  };
  const { collect } = ctx.deps.config.settings;
  collect.sources = { ...collect.sources, alpha: source, pages: source };
});

afterAll(async () => {
  await ctx?.close();
});

/** Plays the worker: one announcement with its postings, the first one retained. */
async function collected(
  tx: Transaction,
  userId: string,
  ...postings: Array<{ source: string; externalId: string; title: string; seen: Date }>
) {
  const seen = postings[0]!.seen;
  const [offer] = await tx
    .insert(schema.offers)
    .values({ userId, firstSeenAt: seen, lastSeenAt: seen })
    .returning();
  const rows = await tx
    .insert(schema.jobOffers)
    .values(
      postings.map((posting) => {
        const { key, bare, refs } = identify(posting.title, '?');
        return {
          userId,
          offerId: offer!.id,
          source: posting.source,
          externalId: posting.externalId,
          title: posting.title,
          contentKey: key,
          bareTitle: bare,
          titleRefs: refs,
          dedupVersion: DEDUP_VERSION,
          url: `https://jobs.example.org/${posting.source}/${posting.externalId}`,
          firstSeenAt: posting.seen,
          lastSeenAt: posting.seen,
        };
      }),
    )
    .returning();
  await tx
    .update(schema.offers)
    .set({ retainedId: rows[0]!.id })
    .where(eq(schema.offers.id, offer!.id));
  return { offerId: offer!.id, postingIds: rows.map((row) => row.id) };
}

describe('week by week (ADR 0028)', () => {
  // Wednesday 25 November 2026, 11:00 in Brussels: the weeks start on 23, 16, 9 and 2 November.
  const NOW = new Date('2026-11-25T10:00:00Z');
  const day = (date: string) => new Date(`${date}T10:00:00Z`);

  async function scored(tx: Transaction, userId: string, offerId: string, score: number) {
    await tx.insert(schema.offerScores).values({
      userId,
      offerId,
      method: 'rules',
      score,
      confidence: 'low',
      profileVersion: 'p',
      offerVersion: 'o',
    });
  }

  async function seed(userId: string) {
    await withUser(ctx.deps.db, userId, async (tx) => {
      // Alone at alpha this week, 85.
      const one = await collected(tx, userId, {
        source: 'alpha',
        externalId: 'w1',
        title: 'Weekly one',
        seen: day('2026-11-24'),
      });
      await scored(tx, userId, one.offerId, 85);
      // Found by both sources last week, 90.
      const two = await collected(
        tx,
        userId,
        { source: 'alpha', externalId: 'w2', title: 'Weekly two', seen: day('2026-11-17') },
        { source: 'pages', externalId: 'w2', title: 'Weekly two', seen: day('2026-11-18') },
      );
      await scored(tx, userId, two.offerId, 90);
      // Two weeks ago at alpha, 40.
      const three = await collected(tx, userId, {
        source: 'alpha',
        externalId: 'w3',
        title: 'Weekly three',
        seen: day('2026-11-10'),
      });
      await scored(tx, userId, three.offerId, 40);
      // Set aside by the filter: never counted, whatever its score.
      const four = await collected(tx, userId, {
        source: 'alpha',
        externalId: 'w4',
        title: 'Weekly four',
        seen: day('2026-11-24'),
      });
      await scored(tx, userId, four.offerId, 95);
      await tx
        .update(schema.offers)
        .set({ excludedReason: 'too_far' })
        .where(eq(schema.offers.id, four.offerId));
      // Three weeks ago at pages, not scored yet.
      await collected(tx, userId, {
        source: 'pages',
        externalId: 'w5',
        title: 'Weekly five',
        seen: day('2026-11-03'),
      });
    });
  }

  /** A scheduled run of each source, long enough ago for the flag to judge it. */
  async function ranSince(userId: string, at: Date) {
    await withUser(ctx.deps.db, userId, async (tx) => {
      const [pass] = await tx
        .insert(schema.collectionPasses)
        .values({ userId, trigger: 'scheduled', sources: ['alpha', 'pages'], status: 'done' })
        .returning();
      for (const source of ['alpha', 'pages']) {
        await tx.insert(schema.sourceRuns).values({
          userId,
          passId: pass!.id,
          source,
          trigger: 'scheduled',
          status: 'succeeded',
          readCount: 3,
          startedAt: at,
          finishedAt: at,
          createdAt: at,
        });
      }
    });
  }

  const week = (start: string, current: boolean, counts: Partial<Record<string, number>>) => ({
    start,
    current,
    kept: 0,
    scored: 0,
    top: 0,
    topOnly: 0,
    ...counts,
  });

  it('show each week, and what this source alone found', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'weekly');
    await seed(userId);
    ctx.deps.now = () => NOW;
    try {
      const listed = (await browser.get('/api/sources')).json<SourcesResponse>();
      const alpha = listed.sources.find((source) => source.name === 'alpha')!;
      expect(alpha.relevance).toEqual({
        scored: 3,
        top: 2,
        topOnly: 1,
        weeks: [
          week('2026-11-23', true, { kept: 1, scored: 1, top: 1, topOnly: 1 }),
          week('2026-11-16', false, { kept: 1, scored: 1, top: 1 }),
          week('2026-11-09', false, { kept: 1, scored: 1 }),
          week('2026-11-02', false, {}),
        ],
      });
      const pages = listed.sources.find((source) => source.name === 'pages')!;
      expect(pages.relevance).toEqual({
        scored: 1,
        top: 1,
        topOnly: 0,
        weeks: [
          week('2026-11-23', true, {}),
          week('2026-11-16', false, { kept: 1, scored: 1, top: 1 }),
          week('2026-11-09', false, {}),
          week('2026-11-02', false, { kept: 1 }),
        ],
      });
      // Another account sees none of it.
      const other = await signedInBrowser(ctx, 'weekly-other');
      const theirs = (await other.browser.get('/api/sources')).json<SourcesResponse>();
      expect(theirs.sources.every((source) => source.relevance.scored === 0)).toBe(true);
    } finally {
      delete ctx.deps.now;
    }
  });

  it('flag an active source running for a month without enough offers of 80 or more', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'flagged');
    await seed(userId);
    const { relevance } = ctx.deps.config.settings.collect;
    ctx.deps.now = () => NOW;
    relevance.minTop = 2;
    const flags = async () =>
      Object.fromEntries(
        (await browser.get('/api/sources'))
          .json<SourcesResponse>()
          .sources.map((source) => [source.name, source.flag]),
      );
    try {
      // Running for less than the period: nothing is judged yet.
      await ranSince(userId, day('2026-11-20'));
      expect(await flags()).toEqual({ alpha: null, pages: null });
      // Running for 30 days: pages brought one offer of 80 or more, under the two asked for.
      await ranSince(userId, day('2026-10-01'));
      expect(await flags()).toEqual({ alpha: null, pages: { days: 30, minTop: 2, top: 1 } });
      // Switched off, it is no longer flagged: Mehdi decided.
      const off = await browser.send('PATCH', '/api/sources/pages', { enabled: false });
      expect(off.statusCode).toBe(200);
      expect(await flags()).toEqual({ alpha: null, pages: null });
    } finally {
      relevance.minTop = 1;
      delete ctx.deps.now;
    }
  });

  it('show what each keyword brought, accents and case aside, and flag the idle ones', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'keywords');
    await withUser(ctx.deps.db, userId, async (tx) => {
      const created = day('2026-10-01');
      const keywords = await tx
        .insert(schema.searchKeywords)
        .values([
          { userId, keyword: 'Contrôleur de gestion', language: 'fr', priority: true },
          { userId, keyword: 'analyste', language: 'fr' },
          { userId, keyword: 'refusé', language: 'fr', status: 'rejected' },
        ])
        .returning();
      for (const keyword of keywords) {
        await tx
          .update(schema.searchKeywords)
          .set({ createdAt: created })
          .where(eq(schema.searchKeywords.id, keyword.id));
      }
      await tx
        .insert(schema.searchKeywords)
        .values({ userId, keyword: 'comptable', language: 'fr', createdAt: day('2026-11-20') });
      const postings = [
        {
          id: 'k1',
          keyword: 'contrôleur de gestion',
          source: 'alpha',
          seen: '2026-11-24',
          score: 85,
        },
        {
          id: 'k2',
          keyword: 'Controleur de gestion',
          source: 'pages',
          seen: '2026-11-18',
          score: 60,
        },
        { id: 'k3', keyword: null, source: 'alpha', seen: '2026-11-24', score: 90 },
        // Before the weeks shown: it only says when the measure began.
        { id: 'k4', keyword: 'autre', source: 'alpha', seen: '2026-10-02', score: 10 },
      ];
      for (const posting of postings) {
        const { offerId, postingIds } = await collected(tx, userId, {
          source: posting.source,
          externalId: posting.id,
          title: `Keyword ${posting.id}`,
          seen: day(posting.seen),
        });
        await tx
          .update(schema.jobOffers)
          .set({ keyword: posting.keyword })
          .where(eq(schema.jobOffers.id, postingIds[0]!));
        await scored(tx, userId, offerId, posting.score);
      }
    });
    // Another account's posting under the same keyword is not counted.
    const other = await signedInBrowser(ctx, 'keywords-other');
    await withUser(ctx.deps.db, other.userId, async (tx) => {
      const { postingIds } = await collected(tx, other.userId, {
        source: 'alpha',
        externalId: 'x1',
        title: 'Other keyword',
        seen: day('2026-11-24'),
      });
      await tx
        .update(schema.jobOffers)
        .set({ keyword: 'Contrôleur de gestion' })
        .where(eq(schema.jobOffers.id, postingIds[0]!));
    });

    ctx.deps.now = () => NOW;
    try {
      const response = await browser.get('/api/keywords/relevance');
      expect(response.statusCode).toBe(200);
      const body = response.json<KeywordsRelevanceResponse>();
      expect(body).toMatchObject({
        since: '2026-11-02',
        weeks: 4,
        measuredSince: day('2026-10-02').toISOString(),
      });
      expect(body.keywords.map(({ id: _id, ...rest }) => rest)).toEqual([
        {
          keyword: 'Contrôleur de gestion',
          language: 'fr',
          priority: true,
          brought: 2,
          scored: 2,
          top: 1,
          sources: ['alpha', 'pages'],
          flag: null,
        },
        {
          keyword: 'analyste',
          language: 'fr',
          priority: false,
          brought: 0,
          scored: 0,
          top: 0,
          sources: [],
          flag: { days: 30, minTop: 1, top: 0 },
        },
        // Too recent to be judged.
        {
          keyword: 'comptable',
          language: 'fr',
          priority: false,
          brought: 0,
          scored: 0,
          top: 0,
          sources: [],
          flag: null,
        },
      ]);
    } finally {
      delete ctx.deps.now;
    }
    expect(
      (await ctx.app.inject({ method: 'GET', url: '/api/keywords/relevance' })).statusCode,
    ).toBe(401);
  });
});

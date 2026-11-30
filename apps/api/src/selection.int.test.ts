import { DEDUP_VERSION, identify } from '@job4me/collect';
import type {
  Dossier,
  ManualOfferResponse,
  Offer,
  OfferRoles,
  OffersResponse,
} from '@job4me/contracts';
import { eq, schema, type Transaction, withUser } from '@job4me/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp } from './testing/app';
import { signedInBrowser } from './testing/session';

// The selection of the offers of 80 or more within the quota, and the roles that may interest
// (phase 6 plan, lot 3; ADR 0026). Fictitious employers and offers only.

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

/** A collected offer with its score; proposed when `proposedAt` is given. */
async function collected(
  tx: Transaction,
  userId: string,
  offer: { title: string; score: number; description?: string; proposedAt?: Date },
) {
  const [row] = await tx
    .insert(schema.offers)
    .values({ userId, alertedAt: offer.proposedAt ?? null })
    .returning();
  const { key, bare, refs } = identify(offer.title, 'Exemple Retail');
  await tx.insert(schema.jobOffers).values({
    userId,
    offerId: row!.id,
    source: 'forem',
    externalId: offer.title,
    title: offer.title,
    company: 'Exemple Retail',
    description: offer.description ?? '',
    contentKey: key,
    bareTitle: bare,
    titleRefs: refs,
    dedupVersion: DEDUP_VERSION,
    url: `https://jobs.example.org/forem/${encodeURIComponent(offer.title)}`,
  });
  await tx.insert(schema.offerScores).values({
    userId,
    offerId: row!.id,
    method: 'rules',
    score: offer.score,
    confidence: 'low',
    factors: [],
    profileVersion: 'p',
    offerVersion: 'o',
  });
  return row!.id;
}

describe('the offers of 80 or more', () => {
  it('wait until they are proposed, and their dossier with them', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'selection');
    const { waiting, proposed, middling } = await withUser(ctx.deps.db, userId, async (tx) => {
      await tx.insert(schema.targetJobs).values({ userId, title: 'Comptable', position: 0 });
      return {
        waiting: await collected(tx, userId, { title: 'Comptable (H/F/X)', score: 90 }),
        proposed: await collected(tx, userId, {
          title: 'Comptable senior',
          score: 85,
          proposedAt: new Date(),
        }),
        middling: await collected(tx, userId, { title: 'Aide-comptable', score: 70 }),
      };
    });
    const offer = async (id: string) => (await browser.get(`/api/offers/${id}`)).json<Offer>();
    expect((await offer(waiting)).proposal).toBe('waiting');
    expect((await offer(proposed)).proposal).toBe('proposed');
    expect((await offer(middling)).proposal).toBeNull();

    const refused = await browser.post(`/api/offers/${waiting}/dossier`, {});
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'offer_waiting' });
    expect((await browser.post(`/api/offers/${middling}/dossier`, {})).statusCode).toBe(200);

    // The home page lists the offers proposed this week.
    const week = (await browser.get('/api/offers?view=proposed')).json<OffersResponse>();
    expect(week.offers.map((item) => item.id)).toEqual([proposed]);

    // Once proposed, its dossier is prepared.
    await withUser(ctx.deps.db, userId, (tx) =>
      tx.update(schema.offers).set({ alertedAt: new Date() }).where(eq(schema.offers.id, waiting)),
    );
    const made = await browser.post(`/api/offers/${waiting}/dossier`, {});
    expect(made.statusCode).toBe(200);
    expect(made.json<Dossier>().offerTitle).toBe('Comptable (H/F/X)');
  });

  it('never keep an offer added by hand waiting', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'selection-manual');
    await withUser(ctx.deps.db, userId, (tx) =>
      tx.insert(schema.targetJobs).values({ userId, title: 'Comptable', position: 0 }),
    );
    const added = await browser.post('/api/offers', {
      title: 'Comptable (H/F/X)',
      company: 'Exemple Retail',
      url: 'https://example.org/offres/comptable',
      text: 'Comptabilité générale et TVA.',
    });
    const { offer } = added.json<ManualOfferResponse>();
    await withUser(ctx.deps.db, userId, (tx) =>
      tx
        .update(schema.offerScores)
        .set({ score: 95 })
        .where(eq(schema.offerScores.offerId, offer.id)),
    );
    expect((await browser.get(`/api/offers/${offer.id}`)).json<Offer>().proposal).toBeNull();
    expect((await browser.post(`/api/offers/${offer.id}/dossier`, {})).statusCode).toBe(200);
  });
});

describe('the roles that may interest', () => {
  it('show another title asking for the profile skills, in Premium only', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'roles');
    const text = 'Déclarations TVA, encodage sur Winbooks, tableaux Excel et reporting dans SAP.';
    const ids = await withUser(ctx.deps.db, userId, async (tx) => {
      await tx.insert(schema.targetJobs).values({ userId, title: 'Comptable', position: 0 });
      for (const name of ['TVA', 'Winbooks', 'Excel', 'SAP']) {
        await tx.insert(schema.skills).values({ userId, name });
      }
      return {
        other: await collected(tx, userId, {
          title: 'Gestionnaire de dossiers fiscaux',
          score: 72,
          description: text,
        }),
        target: await collected(tx, userId, {
          title: 'Comptable senior',
          score: 75,
          description: text,
        }),
        few: await collected(tx, userId, {
          title: 'Assistant administratif',
          score: 70,
          description: 'Classement, accueil et tableaux Excel.',
        }),
        high: await collected(tx, userId, {
          title: 'Fiscaliste',
          score: 85,
          description: text,
        }),
      };
    });
    const premium = (await browser.get('/api/offers/roles')).json<OfferRoles>();
    expect(premium.allowed).toBe(true);
    expect(premium.roles.map((role) => [role.offer.id, role.skills])).toEqual([
      [ids.other, ['TVA', 'Winbooks', 'Excel', 'SAP']],
    ]);

    await browser.send('PUT', '/api/subscription', { plan: 'basic' });
    expect((await browser.get('/api/offers/roles')).json<OfferRoles>()).toEqual({
      allowed: false,
      roles: [],
    });
  });
});

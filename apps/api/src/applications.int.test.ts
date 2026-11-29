import type { Application, ApplicationList, Dossier, ManualOfferResponse } from '@job4me/contracts';
import { and, eq, schema, withUser } from '@job4me/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './testing/app';
import { signedInBrowser } from './testing/session';

// Applications without sending (phase 5 plan, lot 1; ADR 0025): one per dossier, its history kept,
// a site application marked sent by Mehdi, the changes allowed and no other. Fictitious data only.

let ctx: Awaited<ReturnType<typeof createTestApp>>;

beforeAll(async () => {
  ctx = await createTestApp({ queue: { send: () => Promise.resolve('job') } });
});

afterAll(async () => {
  await ctx?.close();
});

type Browser = Awaited<ReturnType<typeof signedInBrowser>>['browser'];

/** A target job, an offer added by hand with its link, and its dossier. */
async function dossierOf(browser: Browser, userId: string, ready: boolean) {
  await withUser(ctx.deps.db, userId, (tx) =>
    tx.insert(schema.targetJobs).values({ userId, title: 'Comptable', position: 0 }),
  );
  const added = await browser.post('/api/offers', {
    title: 'Comptable (H/F/X)',
    company: 'Exemple Retail',
    url: 'https://example.org/offres/comptable',
    text: 'Clôtures mensuelles et reporting.',
  });
  const { offer } = added.json<ManualOfferResponse>();
  const dossier = (await browser.post(`/api/offers/${offer.id}/dossier`, {})).json<Dossier>();
  if (ready) await browser.post(`/api/dossiers/${dossier.id}/ready`, {});
  return { offerId: offer.id, dossierId: dossier.id };
}

describe('applications', () => {
  it('follows the application of a ready dossier, once, by its site', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'application');
    const { dossierId } = await dossierOf(browser, userId, true);

    const created = await browser.post(`/api/dossiers/${dossierId}/application`, {});
    expect(created.statusCode).toBe(200);
    const application = created.json<Application>();
    expect(application).toMatchObject({
      dossierId,
      offerTitle: 'Comptable (H/F/X)',
      offerCompany: 'Exemple Retail',
      channel: 'site',
      status: 'ready',
      applyUrl: 'https://example.org/offres/comptable',
      sentAt: null,
      dossierStatus: 'ready',
      next: ['sent', 'archived'],
    });
    expect(application.events).toMatchObject([
      { fromStatus: null, toStatus: 'ready', actor: 'user' },
    ]);
    // Asked twice: the same application.
    const again = (
      await browser.post(`/api/dossiers/${dossierId}/application`, {})
    ).json<Application>();
    expect(again.id).toBe(application.id);
    const list = (await browser.get('/api/applications')).json<ApplicationList>();
    expect(list.applications.map((item) => item.id)).toEqual([application.id]);
    const ofDossier = (
      await browser.get(`/api/applications?dossierId=${dossierId}`)
    ).json<ApplicationList>();
    expect(ofDossier.applications).toHaveLength(1);
  });

  it('moves only along the changes allowed, each one kept in the history', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'application-status');
    const { dossierId } = await dossierOf(browser, userId, true);
    const { id } = (
      await browser.post(`/api/dossiers/${dossierId}/application`, {})
    ).json<Application>();
    const path = `/api/applications/${id}/status`;

    const sent = (await browser.post(path, { status: 'sent' })).json<Application>();
    expect(sent.status).toBe('sent');
    expect(sent.sentAt).not.toBeNull();
    const interview = (
      await browser.post(path, { status: 'interview', note: 'Entretien le 3 décembre.' })
    ).json<Application>();
    expect(interview.events.map((event) => [event.fromStatus, event.toStatus, event.note])).toEqual(
      [
        [null, 'ready', null],
        ['ready', 'sent', null],
        ['sent', 'interview', 'Entretien le 3 décembre.'],
      ],
    );
    expect(interview.next).toEqual(['rejected', 'offer', 'archived']);

    const refused = await browser.post(path, { status: 'ready' });
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'status_not_allowed' });
    // The sending statuses belong to the send service.
    expect((await browser.post(path, { status: 'scheduled' })).statusCode).toBe(409);
  });

  it('starts « à examiner » while its dossier is not ready, then waits for it', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'application-review');
    const { dossierId } = await dossierOf(browser, userId, false);
    const application = (
      await browser.post(`/api/dossiers/${dossierId}/application`, {})
    ).json<Application>();
    expect(application).toMatchObject({
      status: 'to_review',
      dossierStatus: 'draft',
      next: ['archived'],
    });
    const path = `/api/applications/${application.id}/status`;
    // « Dossier prêt » waits for the dossier to be ready.
    expect((await browser.post(path, { status: 'ready' })).statusCode).toBe(409);
    await browser.post(`/api/dossiers/${dossierId}/ready`, {});
    const read = (await browser.get(`/api/applications/${application.id}`)).json<Application>();
    expect(read).toMatchObject({ dossierStatus: 'ready', next: ['ready', 'archived'] });
    const ready = (await browser.post(path, { status: 'ready' })).json<Application>();
    expect(ready).toMatchObject({ status: 'ready', next: ['sent', 'archived'] });
  });

  it('keeps each application to its account, and its history never rewritten', async () => {
    const alice = await signedInBrowser(ctx, 'application-alice');
    const { dossierId } = await dossierOf(alice.browser, alice.userId, true);
    const { id } = (
      await alice.browser.post(`/api/dossiers/${dossierId}/application`, {})
    ).json<Application>();
    const bob = await signedInBrowser(ctx, 'application-bob');
    expect((await bob.browser.get(`/api/applications/${id}`)).statusCode).toBe(404);
    expect(
      (await bob.browser.post(`/api/applications/${id}/status`, { status: 'sent' })).statusCode,
    ).toBe(404);
    expect((await bob.browser.post(`/api/dossiers/${dossierId}/application`, {})).statusCode).toBe(
      404,
    );
    expect(
      (await bob.browser.get('/api/applications')).json<ApplicationList>().applications,
    ).toEqual([]);
    // The application's role may add to the history, never change it.
    await expect(
      withUser(ctx.deps.db, alice.userId, (tx) =>
        tx
          .update(schema.applicationEvents)
          .set({ note: 'réécrit' })
          .where(eq(schema.applicationEvents.applicationId, id)),
      ),
    ).rejects.toThrow();
  });

  it('outlives the purge of its offer, which it still names', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'application-purge');
    const { offerId, dossierId } = await dossierOf(browser, userId, true);
    const { id } = (
      await browser.post(`/api/dossiers/${dossierId}/application`, {})
    ).json<Application>();
    await withUser(ctx.deps.db, userId, (tx) =>
      tx
        .delete(schema.offers)
        .where(and(eq(schema.offers.id, offerId), eq(schema.offers.userId, userId))),
    );
    const read = (await browser.get(`/api/applications/${id}`)).json<Application>();
    expect(read).toMatchObject({ offerId: null, offerTitle: 'Comptable (H/F/X)' });
  });
});

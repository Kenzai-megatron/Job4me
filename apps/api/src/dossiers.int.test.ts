import type {
  DocumentVersion,
  Dossier,
  DossierList,
  LetterContent,
  ManualOfferResponse,
  MasterCv,
} from '@job4me/contracts';
import { and, appendDocumentVersion, eq, schema, withUser } from '@job4me/db';
import { extractImport } from '@job4me/imports/extract';
import { pdfTextItems } from '@job4me/imports/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './testing/app';
import { signedInBrowser } from './testing/session';

// The dossier of an offer without AI (phase 4 plan, section 5; ADR 0020): the CV adapted from a
// master CV by order only, the letter and the mail from templates, one dossier per offer, kept to
// its account, exported with the identity's header. A fictitious profile only.

let ctx: Awaited<ReturnType<typeof createTestApp>>;

/** The jobs the API asked the worker to run. */
const queued: Array<{ name: string; data: unknown }> = [];

beforeAll(async () => {
  ctx = await createTestApp({
    queue: {
      send: (name: string, data: unknown) => {
        queued.push({ name, data });
        return Promise.resolve('job');
      },
    },
  });
});

afterAll(async () => {
  await ctx?.close();
});

const identity = {
  fullName: 'Alex Exemple',
  email: 'alex.exemple@example.org',
  phone: '+32 470 12 34 56',
  commune: 'Schaerbeek',
  drivingLicences: ['B'],
  transport: [],
};

const limits = {
  archive: {
    maxEntries: 100,
    maxTotalUncompressedBytes: 50_000_000,
    maxEntryUncompressedBytes: 20_000_000,
    maxCompressionRatio: 200,
    minRatioCheckBytes: 100_000,
  },
  maxPdfPages: 10,
  maxExtractedChars: 100_000,
  maxLinkedinRows: 100,
};

/** A fictitious profile: two target jobs, an experience with two achievements, two skills. */
async function profileOf(userId: string, jobs = ['Comptable', 'Contrôleur de gestion']) {
  return withUser(ctx.deps.db, userId, async (tx) => {
    const targetJobs = jobs.length
      ? await tx
          .insert(schema.targetJobs)
          .values(jobs.map((title, position) => ({ userId, title, position })))
          .returning()
      : [];
    const [experience] = await tx
      .insert(schema.experiences)
      .values({
        userId,
        title: 'Comptable',
        employer: 'Exemple SA',
        startMonth: '2021-09',
        current: true,
      })
      .returning();
    const facts = await tx
      .insert(schema.facts)
      .values([
        {
          userId,
          text: 'Clôtures mensuelles en 5 jours au lieu de 8.',
          experienceId: experience!.id,
        },
        {
          userId,
          text: 'Migration de la comptabilité vers Winbooks.',
          experienceId: experience!.id,
        },
      ])
      .returning();
    await tx.insert(schema.skills).values([
      { userId, name: 'Winbooks', level: 'expert', years: 4 },
      { userId, name: 'SAP', level: 'intermediate', years: 2 },
    ]);
    return { jobs: targetJobs, facts };
  });
}

async function offerOf(
  browser: Awaited<ReturnType<typeof signedInBrowser>>['browser'],
  userId: string,
  recognised: string | null,
) {
  const response = await browser.post('/api/offers', {
    title: 'Contrôleur de gestion (H/F/X)',
    company: 'Exemple Retail',
    text: 'Reporting sous SAP et migration de la comptabilité vers un nouvel outil.',
  });
  const { offer } = response.json<ManualOfferResponse>();
  if (recognised) {
    await withUser(ctx.deps.db, userId, (tx) =>
      tx.insert(schema.offerScores).values({
        userId,
        offerId: offer.id,
        method: 'rules',
        score: 82,
        confidence: 'low',
        factors: [{ kind: 'title', strength: 'target', match: recognised }],
        profileVersion: 'p',
        offerVersion: 'o',
      }),
    );
  }
  return offer.id;
}

const textOf = (dossier: Dossier) => JSON.stringify([dossier.cv, dossier.letter, dossier.mail]);

describe('dossiers', () => {
  it('prepares the adapted CV, the letter and the mail from the master CV of the recognised job, once', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'dossier');
    await browser.send('PUT', '/api/profile/identity', identity);
    const { jobs } = await profileOf(userId);
    await browser.post('/api/master-cvs', { targetJobId: jobs[0]!.id });
    const controller = (
      await browser.post('/api/master-cvs', { targetJobId: jobs[1]!.id })
    ).json<MasterCv>();
    await browser.send('PUT', `/api/master-cvs/${controller.id}`, {
      template: 'modern',
      layout: { order: [], hidden: [], summary: null, licences: false },
    });
    const offerId = await offerOf(browser, userId, 'Contrôleur de gestion');

    const response = await browser.post(`/api/offers/${offerId}/dossier`, {});
    expect(response.statusCode).toBe(200);
    const dossier = response.json<Dossier>();
    expect(dossier).toMatchObject({
      offerId,
      offerTitle: 'Contrôleur de gestion (H/F/X)',
      offerCompany: 'Exemple Retail',
      status: 'draft',
      language: 'fr',
      masterCvId: controller.id,
      targetJob: 'Contrôleur de gestion',
      relevance: { facts: 1, skills: 1 },
      cv: { version: { number: 1, origin: 'profile' }, content: { template: 'modern' } },
      letter: { version: { number: 1, origin: 'template' }, content: { template: 'modern' } },
      mail: { version: { number: 1, origin: 'template' } },
    });
    // The skill the offer names first; the achievement it asks for first.
    const skills = dossier.cv.content.sections.find((section) => section.kind === 'skills');
    expect(skills?.entries.map((entry) => entry.heading.text)).toEqual(['SAP', 'Winbooks']);
    const experience = dossier.cv.content.sections.find((section) => section.kind === 'experience');
    expect(experience?.entries[0]?.lines.map((line) => line.text)).toEqual([
      'Migration de la comptabilité vers Winbooks.',
      'Clôtures mensuelles en 5 jours au lieu de 8.',
    ]);
    expect(dossier.letter.content.subject.text).toBe(
      'Candidature au poste « Contrôleur de gestion (H/F/X) »',
    );
    expect(dossier.mail.content.subject.text).toBe('Candidature : Contrôleur de gestion (H/F/X)');
    // The identity never enters a document: it is added at export.
    for (const value of [identity.fullName, identity.email, identity.phone, identity.commune]) {
      expect(textOf(dossier)).not.toContain(value);
    }

    // Asked twice: the same dossier.
    const again = (await browser.post(`/api/offers/${offerId}/dossier`, {})).json<Dossier>();
    expect(again.id).toBe(dossier.id);
    const all = (await browser.get('/api/dossiers')).json<DossierList>();
    expect(all.dossiers.map((item) => item.id)).toEqual([dossier.id]);
    const ofOffer = (await browser.get(`/api/dossiers?offerId=${offerId}`)).json<DossierList>();
    expect(ofOffer.dossiers).toHaveLength(1);
    const read = (await browser.get(`/api/dossiers/${dossier.id}`)).json<Dossier>();
    expect(read).toEqual(dossier);
  });

  it('starts from the first master CV, else the first target job, and needs one', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'dossier-start');
    await profileOf(userId, []);
    const offerId = await offerOf(browser, userId, null);
    const refused = await browser.post(`/api/offers/${offerId}/dossier`, {});
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ error: 'dossier_needs_target_job' });

    await withUser(ctx.deps.db, userId, (tx) =>
      tx.insert(schema.targetJobs).values({ userId, title: 'Analyste financier', position: 0 }),
    );
    const dossier = (await browser.post(`/api/offers/${offerId}/dossier`, {})).json<Dossier>();
    expect(dossier).toMatchObject({ masterCvId: null, targetJob: 'Analyste financier' });
  });

  it('exports the letter with the header and the signature, the CV under the offer’s name; never the mail', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'dossier-export');
    await browser.send('PUT', '/api/profile/identity', identity);
    await profileOf(userId);
    const offerId = await offerOf(browser, userId, 'Comptable');
    const dossier = (await browser.post(`/api/offers/${offerId}/dossier`, {})).json<Dossier>();

    const pdf = await browser.get(`/api/documents/${dossier.letter.documentId}/export?format=pdf`);
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers['content-disposition']).toBe(
      `attachment; filename="Lettre - Controleur de gestion (H F X).pdf"; filename*=UTF-8''Lettre%20-%20Contr%C3%B4leur%20de%20gestion%20(H%20F%20X).pdf`,
    );
    const { document } = await extractImport('cv_pdf', pdf.rawPayload, limits);
    // The prose wraps over several lines of the page: read it as one.
    const text = (document.kind === 'text' ? document.text : '').replace(/\s+/gu, ' ');
    const expected = [
      'Alex Exemple',
      'alex.exemple@example.org',
      'Exemple Retail',
      'Schaerbeek, le',
      'Objet : Candidature au poste « Contrôleur de gestion (H/F/X) »',
      'Madame, Monsieur,',
      'J’occupe actuellement le poste de Comptable chez Exemple SA, depuis septembre 2021.',
      'Migration de la comptabilité vers Winbooks.',
      'Veuillez agréer, Madame, Monsieur, l’expression de mes salutations distinguées.',
      'Alex Exemple',
    ];
    let from = 0;
    for (const piece of expected) {
      const at = text.indexOf(piece, from);
      expect(at, piece).toBeGreaterThanOrEqual(from);
      from = at + piece.length;
    }
    const items = await pdfTextItems(pdf.rawPayload);
    expect(Math.min(...items.map((item) => item.size))).toBeGreaterThanOrEqual(9);

    const docx = await browser.get(
      `/api/documents/${dossier.letter.documentId}/export?format=docx`,
    );
    expect(docx.statusCode).toBe(200);
    const read = await extractImport('cv_docx', docx.rawPayload, limits);
    const docxText = read.document.kind === 'text' ? read.document.text : '';
    expect(docxText).toContain('Objet : Candidature au poste « Contrôleur de gestion (H/F/X) »');
    expect(docxText).toContain('Alex Exemple');

    const cv = await browser.get(`/api/documents/${dossier.cv.documentId}/export?format=pdf`);
    expect(cv.headers['content-disposition']).toContain(
      `filename*=UTF-8''CV%20-%20Contr%C3%B4leur%20de%20gestion%20(H%20F%20X).pdf`,
    );
    const mail = await browser.get(`/api/documents/${dossier.mail.documentId}/export?format=pdf`);
    expect(mail.statusCode).toBe(404);
  });

  it('keeps each dossier to its account', async () => {
    const alice = await signedInBrowser(ctx, 'dossier-alice');
    await profileOf(alice.userId);
    const offerId = await offerOf(alice.browser, alice.userId, null);
    const dossier = (
      await alice.browser.post(`/api/offers/${offerId}/dossier`, {})
    ).json<Dossier>();
    const bob = await signedInBrowser(ctx, 'dossier-bob');
    await profileOf(bob.userId);
    expect((await bob.browser.get(`/api/dossiers/${dossier.id}`)).statusCode).toBe(404);
    expect((await bob.browser.post(`/api/offers/${offerId}/dossier`, {})).statusCode).toBe(404);
    expect(
      (await bob.browser.get(`/api/documents/${dossier.letter.documentId}/export?format=pdf`))
        .statusCode,
    ).toBe(404);
    expect((await bob.browser.get('/api/dossiers')).json<DossierList>().dossiers).toEqual([]);
  });

  it('outlives the purge of its offer, which it still names', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'dossier-purge');
    await profileOf(userId);
    const offerId = await offerOf(browser, userId, null);
    const dossier = (await browser.post(`/api/offers/${offerId}/dossier`, {})).json<Dossier>();
    await withUser(ctx.deps.db, userId, (tx) =>
      tx
        .delete(schema.offers)
        .where(and(eq(schema.offers.id, offerId), eq(schema.offers.userId, userId))),
    );
    const read = (await browser.get(`/api/dossiers/${dossier.id}`)).json<Dossier>();
    expect(read).toMatchObject({ offerId: null, offerTitle: 'Contrôleur de gestion (H/F/X)' });
    expect(read.letter.documentId).toBe(dossier.letter.documentId);
  });

  it('queues the writing by Claude once, and never exports a line the check blocks', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'dossier-write');
    await profileOf(userId);
    const offerId = await offerOf(browser, userId, null);
    const dossier = (await browser.post(`/api/offers/${offerId}/dossier`, {})).json<Dossier>();
    expect(dossier.writing).toEqual({ status: 'idle', error: null, at: null });

    const asked = await browser.post(`/api/dossiers/${dossier.id}/write`, {});
    expect(asked.statusCode).toBe(200);
    expect(asked.json<Dossier>().writing.status).toBe('queued');
    const jobs = () => queued.filter((job) => job.name === 'dossier_write');
    expect(jobs()).toEqual([
      { name: 'dossier_write', data: { userId, dossierId: dossier.id, language: 'fr' } },
    ]);
    // Asked again while pending: the same writing, no second call.
    expect((await browser.post(`/api/dossiers/${dossier.id}/write`, {})).statusCode).toBe(200);
    expect(jobs()).toHaveLength(1);

    // The worker wrote a version where one line says more than its facts.
    const blocked = {
      ...dossier.letter.content,
      paragraphs: [
        ...dossier.letter.content.paragraphs,
        {
          key: 'body1',
          lines: [
            {
              key: 'line:1-1',
              text: 'J’ai mené un audit sous SAP.',
              sources: [],
              origin: 'claude',
              check: { status: 'blocked', reason: 'name', detail: 'SAP' },
            },
          ],
        },
      ],
    };
    await withUser(ctx.deps.db, userId, (tx) =>
      appendDocumentVersion(tx, userId, dossier.letter.documentId, blocked, 'claude'),
    );
    const refused = await browser.get(
      `/api/documents/${dossier.letter.documentId}/export?format=pdf`,
    );
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'document_blocked' });
    // The version without AI stays downloadable.
    const first = await browser.get(
      `/api/documents/${dossier.letter.documentId}/export?format=pdf&version=1`,
    );
    expect(first.statusCode).toBe(200);

    const bob = await signedInBrowser(ctx, 'dossier-write-bob');
    expect((await bob.browser.post(`/api/dossiers/${dossier.id}/write`, {})).statusCode).toBe(404);
  });

  it('corrects a line by hand: a new version, the line Mehdi’s own, never blocked', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'dossier-edit');
    await profileOf(userId);
    const offerId = await offerOf(browser, userId, null);
    const dossier = (await browser.post(`/api/offers/${offerId}/dossier`, {})).json<Dossier>();
    const letterId = dossier.letter.documentId;
    // A version written by Claude, one of its lines blocked (as the worker leaves it).
    const written = {
      ...dossier.letter.content,
      paragraphs: [
        ...dossier.letter.content.paragraphs,
        {
          key: 'body1',
          lines: [
            {
              key: 'line:1-1',
              text: 'J’ai mené un audit sous SAP.',
              sources: [],
              origin: 'claude',
              check: { status: 'blocked', reason: 'name', detail: 'SAP' },
            },
          ],
        },
      ],
    };
    await withUser(ctx.deps.db, userId, (tx) =>
      appendDocumentVersion(tx, userId, letterId, written, 'claude'),
    );
    const path = `/api/documents/${letterId}/lines`;

    const corrected = await browser.send('PUT', path, {
      version: 2,
      key: 'line:1-1',
      text: 'J’ai découvert SAP lors d’une formation.',
    });
    expect(corrected.statusCode).toBe(200);
    const version = corrected.json<DocumentVersion>();
    expect(version).toMatchObject({ number: 3, origin: 'manual' });
    const lines = (version.content as LetterContent).paragraphs.flatMap((p) => p.lines);
    expect(lines.find((line) => line.key === 'line:1-1')).toMatchObject({
      text: 'J’ai découvert SAP lors d’une formation.',
      origin: 'manual',
      check: null,
    });
    // Nothing blocked any more: the letter downloads again.
    expect((await browser.get(`/api/documents/${letterId}/export?format=pdf`)).statusCode).toBe(
      200,
    );
    // A correction made on an older version is refused.
    const stale = await browser.send('PUT', path, { version: 2, key: 'line:1-1', text: 'Autre.' });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ error: 'version_conflict' });

    // Taken out: its paragraph goes with it.
    const removed = (
      await browser.send('PUT', path, { version: 3, key: 'line:1-1', text: null })
    ).json<DocumentVersion>();
    expect(removed.number).toBe(4);
    const after = (removed.content as LetterContent).paragraphs;
    expect(after.some((paragraph) => paragraph.key === 'body1')).toBe(false);

    // The subject stays; a dossier's CV is corrected here, a master CV in the profile.
    expect(
      (await browser.send('PUT', path, { version: 4, key: 'subject', text: null })).statusCode,
    ).toBe(400);
    const cvTitle = await browser.send('PUT', `/api/documents/${dossier.cv.documentId}/lines`, {
      version: 1,
      key: 'title',
      text: 'Comptable confirmé',
    });
    expect(cvTitle.statusCode).toBe(200);
    expect(cvTitle.json<DocumentVersion>()).toMatchObject({ number: 2, origin: 'manual' });
    const jobs = await withUser(ctx.deps.db, userId, (tx) =>
      tx.select().from(schema.targetJobs).where(eq(schema.targetJobs.userId, userId)),
    );
    const master = (
      await browser.post('/api/master-cvs', { targetJobId: jobs[0]!.id })
    ).json<MasterCv>();
    expect(
      (
        await browser.send('PUT', `/api/documents/${master.documentId}/lines`, {
          version: 1,
          key: 'title',
          text: 'Autre titre',
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (await browser.send('PUT', path, { version: 4, key: 'nothing', text: 'x' })).statusCode,
    ).toBe(404);
    const bob = await signedInBrowser(ctx, 'dossier-edit-bob');
    expect(
      (await bob.browser.send('PUT', path, { version: 4, key: 'greeting', text: 'Bonjour,' }))
        .statusCode,
    ).toBe(404);
  });

  it('detects the language of the announcement, writes in it unless asked, exports in it', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'dossier-language');
    await browser.send('PUT', '/api/profile/identity', identity);
    await profileOf(userId);
    const added = await browser.post('/api/offers', {
      title: 'Boekhouder',
      company: 'Voorbeeld NV',
      text: 'Voor onze klant zoeken wij een boekhouder met ervaring in de afsluitingen. Je werkt in een klein team.',
    });
    const { offer } = added.json<ManualOfferResponse>();
    const dossier = (await browser.post(`/api/offers/${offer.id}/dossier`, {})).json<Dossier>();
    // Without AI, the documents stay in French: only Claude translates the facts.
    expect(dossier).toMatchObject({ language: 'fr', offerLanguage: 'nl' });
    await browser.post(`/api/dossiers/${dossier.id}/write`, {});
    expect(queued.at(-1)).toEqual({
      name: 'dossier_write',
      data: { userId, dossierId: dossier.id, language: 'nl' },
    });

    // A Dutch letter downloads with its subject label and its date in Dutch.
    const dutch = {
      ...dossier.letter.content,
      language: 'nl',
      subject: {
        ...dossier.letter.content.subject,
        text: 'Sollicitatie voor de functie ‘Boekhouder’',
      },
    };
    await withUser(ctx.deps.db, userId, (tx) =>
      appendDocumentVersion(tx, userId, dossier.letter.documentId, dutch, 'claude'),
    );
    const pdf = await browser.get(`/api/documents/${dossier.letter.documentId}/export?format=pdf`);
    expect(pdf.statusCode).toBe(200);
    const { document } = await extractImport('cv_pdf', pdf.rawPayload, limits);
    const text = (document.kind === 'text' ? document.text : '').replace(/\s+/gu, ' ');
    expect(text).toContain('Betreft: Sollicitatie voor de functie ‘Boekhouder’');
    expect(text).toMatch(/Schaerbeek, \d{1,2} [a-z]+ \d{4}/u);
    expect(text).not.toContain('Objet');
  });

  it('is ready only without a blocked line, goes back to draft on any change, brings a version back', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'dossier-ready');
    await profileOf(userId);
    const offerId = await offerOf(browser, userId, null);
    const dossier = (await browser.post(`/api/offers/${offerId}/dossier`, {})).json<Dossier>();
    const letterId = dossier.letter.documentId;

    const ready = await browser.post(`/api/dossiers/${dossier.id}/ready`, {});
    expect(ready.statusCode).toBe(200);
    expect(ready.json<Dossier>().status).toBe('ready');
    // A correction takes it back to draft.
    await browser.send('PUT', `/api/documents/${letterId}/lines`, {
      version: 1,
      key: 'greeting',
      text: 'Bonjour,',
    });
    expect((await browser.get(`/api/dossiers/${dossier.id}`)).json<Dossier>().status).toBe('draft');

    // A version with a blocked line: never ready.
    const blocked = {
      ...dossier.letter.content,
      paragraphs: [
        ...dossier.letter.content.paragraphs,
        {
          key: 'body1',
          lines: [
            {
              key: 'line:1-1',
              text: 'J’ai mené un audit sous SAP.',
              sources: [],
              origin: 'claude',
              check: { status: 'blocked', reason: 'name', detail: 'SAP' },
            },
          ],
        },
      ],
    };
    await withUser(ctx.deps.db, userId, (tx) =>
      appendDocumentVersion(tx, userId, letterId, blocked, 'claude'),
    );
    const refused = await browser.post(`/api/dossiers/${dossier.id}/ready`, {});
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'dossier_blocked' });

    // Version 2 (the corrected one) brought back: a new version, origin « restored ».
    const restored = await browser.post(`/api/documents/${letterId}/restore`, {
      version: 3,
      from: 2,
    });
    expect(restored.statusCode).toBe(200);
    const version = restored.json<DocumentVersion>();
    expect(version).toMatchObject({ number: 4, origin: 'restored' });
    const second = (
      await browser.get(`/api/documents/${letterId}/versions/2`)
    ).json<DocumentVersion>();
    expect(version.content).toEqual(second.content);
    expect((await browser.post(`/api/dossiers/${dossier.id}/ready`, {})).statusCode).toBe(200);
    const draft = await browser.post(`/api/dossiers/${dossier.id}/draft`, {});
    expect(draft.json<Dossier>().status).toBe('draft');

    // On an older version, or for a master CV: refused.
    expect(
      (await browser.post(`/api/documents/${letterId}/restore`, { version: 3, from: 1 }))
        .statusCode,
    ).toBe(409);
    const jobs = await withUser(ctx.deps.db, userId, (tx) =>
      tx.select().from(schema.targetJobs).where(eq(schema.targetJobs.userId, userId)),
    );
    const master = (
      await browser.post('/api/master-cvs', { targetJobId: jobs[0]!.id })
    ).json<MasterCv>();
    expect(
      (await browser.post(`/api/documents/${master.documentId}/restore`, { version: 1, from: 1 }))
        .statusCode,
    ).toBe(404);
  });

  it('is never ready with a CV of more than two pages', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'dossier-long');
    const { jobs } = await profileOf(userId);
    await withUser(ctx.deps.db, userId, async (tx) => {
      const experiences = await tx
        .insert(schema.experiences)
        .values(
          [1, 2, 3].map((n) => ({
            userId,
            title: `Poste ${n}`,
            employer: `Employeur ${n}`,
            startMonth: `201${n}-01`,
            endMonth: `201${n}-12`,
          })),
        )
        .returning();
      await tx.insert(schema.facts).values(
        experiences.flatMap((experience) =>
          Array.from({ length: 25 }, (_, n) => ({
            userId,
            experienceId: experience.id,
            text: `Réalisation ${n + 1} : un travail décrit en détail, sur assez de mots pour occuper toute une ligne du CV, et même davantage.`,
          })),
        ),
      );
    });
    expect(jobs).toHaveLength(2);
    const offerId = await offerOf(browser, userId, null);
    const dossier = (await browser.post(`/api/offers/${offerId}/dossier`, {})).json<Dossier>();
    const refused = await browser.post(`/api/dossiers/${dossier.id}/ready`, {});
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'cv_too_long' });
  });
});

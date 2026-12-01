import { describe, expect, it } from 'vitest';
import { fakeNetwork, fixtureText, html, runConnector } from '../testing';
import { euCareersConnector } from './eu-careers';
import { talentBrusselsConnector } from './talent-brussels';
import { keywordSlug } from './slugs';
import { vdabConnector } from './vdab';

// Public employment and the VDAB's job pages (ADR 0028; docs/SOURCES.md, section 2.1): pages
// probed on 30/11/2026, their markup kept and their contents made up.

/** Monday 30 November 2026, 13:00 in Brussels. */
const NOW = new Date('2026-11-30T12:00:00Z');

describe('EU Careers', () => {
  it('keeps the open posts in Belgium, never those for civil servants only', async () => {
    const { fetch, calls } = fakeNetwork(() => html(fixtureText('eucareers-page.html')));
    const result = await runConnector(euCareersConnector, { fetch, maxPages: 1, now: NOW });
    expect(result.error).toBeNull();
    expect(calls.map((call) => call.url)).toEqual(['https://eu-careers.europa.eu/jobs_en?page=0']);
    expect(result.read).toBe(5);
    expect(result.offers).toEqual([
      {
        externalId: 'case-handler-officer-4',
        title: 'Case Handler Officer - Infringements',
        company: 'European Commission',
        location: 'Brussels, Belgium',
        postedAt: null,
        url: 'https://eu-careers.europa.eu/jobs/case-handler-officer-4_en',
        description:
          'Nationalité d’un État membre de l’Union européenne exigée. Candidatures jusqu’au 01/12/2026.',
        details: 'Temporary staff · AD 5 - AD 7',
        contract: null,
      },
      expect.objectContaining({
        externalId: 'financial-assistant-2',
        company: 'European External Action Service (EEAS)',
        contract: 'Contrat à durée déterminée',
      }),
    ]);
  });
});

describe('talent.brussels', () => {
  it('reads the French posts once, through the debug comments', async () => {
    const { fetch, calls } = fakeNetwork((url) =>
      html(url.search === '?page=0' ? fixtureText('talentbrussels-page.html') : '<html></html>'),
    );
    const result = await runConnector(talentBrusselsConnector, { fetch, maxPages: 4, now: NOW });
    expect(result.error).toBeNull();
    expect(calls).toHaveLength(2);
    expect(result.read).toBe(3);
    expect(result.offers).toEqual([
      {
        externalId: '600001',
        title: 'Juriste (F/H/X)',
        company: 'Bruxelles Environnement',
        location: 'Bruxelles',
        postedAt: null,
        url: 'https://www.talent.brussels/fr/offres-d-emploi/bruxelles-environnement/juriste-fhx-600001',
        details: 'req901',
      },
      expect.objectContaining({ externalId: '600003', company: 'perspective.brussels' }),
    ]);
  });
});

describe('VDAB', () => {
  it('reads the page of each priority keyword, recent offers only', async () => {
    const { fetch, calls } = fakeNetwork(() => html(fixtureText('vdab-page.html')));
    const result = await runConnector(vdabConnector, {
      fetch,
      keywords: ['Business controller'],
      maxAgeDays: 60,
      now: NOW,
    });
    expect(result.error).toBeNull();
    expect(calls.map((call) => call.url)).toEqual([
      'https://www.vdab.be/vindeenjob/jobs/business-controller',
    ]);
    expect(result.read).toBe(2);
    expect(result.offers).toEqual([
      {
        externalId: '70000001',
        title: 'Business Controller',
        company: 'EXEMPLE NV',
        location: 'DILSEN-STOKKEM',
        postedAt: '2026-11-13',
        url: 'https://www.vdab.be/vindeenjob/vacatures/70000001/business-controller',
        description: 'Fictieve vacature voor een business controller.',
        details: 'Vaste job · Dagwerk',
      },
    ]);
    expect(result.keywords).toEqual(['Business controller']);
  });

  it('never follows the VDAB to a neighbouring page, nor counts a missing one as a failure', async () => {
    const { fetch, calls } = fakeNetwork((url) =>
      url.pathname.endsWith('/controleur-de-gestion')
        ? new Response(null, {
            status: 301,
            headers: { location: 'https://www.vdab.be/vindeenjob/jobs/controleur' },
          })
        : url.pathname.endsWith('/inconnu')
          ? html('Not found', 404)
          : html(fixtureText('vdab-page.html')),
    );
    const result = await runConnector(vdabConnector, {
      fetch,
      keywords: ['Contrôleur de gestion', 'inconnu', 'business controller'],
      now: NOW,
    });
    expect(calls.map((call) => new URL(call.url).pathname)).toEqual([
      '/vindeenjob/jobs/controleur-de-gestion',
      '/vindeenjob/jobs/inconnu',
      '/vindeenjob/jobs/business-controller',
    ]);
    expect(result.error).toBeNull();
    expect(result.warnings).toEqual([]);
    expect(result.offers).toHaveLength(2);
  });

  it('turns a keyword into the address of its page', () => {
    expect(keywordSlug('Business Controller')).toBe('business-controller');
    expect(keywordSlug('Contrôleur de gestion')).toBe('controleur-de-gestion');
    expect(keywordSlug(' C++ / .NET ')).toBe('c-net');
    expect(keywordSlug('***')).toBe('');
  });
});

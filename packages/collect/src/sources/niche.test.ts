import { describe, expect, it } from 'vitest';
import { fakeNetwork, fixture, fixtureText, html, json, runConnector } from '../testing';
import { efinancialcareersConnector } from './efinancialcareers';
import { financeJobsBelgiumConnector, financeVacaturesConnector } from './finance-wordpress';
import { vvbadConnector } from './vvbad';

// Niche sites of a trade (decision D2; docs/SOURCES.md, sections 2.4 and 2.7): answers probed on
// 30/11/2026, their shapes kept and their contents made up.

/** Monday 30 November 2026, 13:00 in Brussels. */
const NOW = new Date('2026-11-30T12:00:00Z');

describe('eFinancialCareers', () => {
  it('searches each keyword around Brussels with the headers of its own pages', async () => {
    const { fetch, calls } = fakeNetwork(() => json(fixture('efinancialcareers-search.json')));
    const result = await runConnector(efinancialcareersConnector, {
      fetch,
      keywords: ['comptable'],
      maxAgeDays: 60,
      radiusKm: 30,
      params: { pageSize: 50, location: 'Brussels, Belgium' },
      now: NOW,
    });
    expect(result.error).toBeNull();
    const url = new URL(calls[0]!.url);
    expect(url.host).toBe('job-search-ui.efinancialcareers.com');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      q: 'comptable',
      location: 'Brussels, Belgium',
      radius: '30',
      pageSize: '50',
    });
    expect(calls[0]!.headers).toMatchObject({
      Origin: 'https://www.efinancialcareers.be',
      Referer: 'https://www.efinancialcareers.be/',
    });
    expect(result.read).toBe(2);
    expect(result.offers).toEqual([
      {
        externalId: 'AbCdEf0000000001',
        title: 'Gestionnaire Comptable',
        company: 'Exemple Assurances',
        location: 'Bruxelles, Belgique',
        postedAt: '2026-11-20',
        url: 'https://www.efinancialcareers.be/emploi-Belgique-Bruxelles-Gestionnaire_Comptable.id20000001',
        // « Competitive » says nothing.
        salary: null,
        description: 'Texte fictif : vous tenez la comptabilité fournisseurs.',
        details: 'CDI · Plein-temps',
        contract: 'CDI',
      },
    ]);
  });
});

describe('the finance WordPress sites', () => {
  it('read the own and aggregated cards, once each, on the right listing', async () => {
    for (const [connector, address] of [
      [financeVacaturesConnector, 'https://www.finance-vacatures.be/finance-jobs/'],
      [financeJobsBelgiumConnector, 'https://www.financejobsbelgium.be/finance-vacatures/'],
    ] as const) {
      const { fetch, calls } = fakeNetwork(() => html(fixtureText('finance-wordpress-page.html')));
      const result = await runConnector(connector, { fetch, now: NOW });
      expect(result.error).toBeNull();
      expect(calls.map((call) => call.url)).toEqual([address]);
      expect(result.read).toBe(4);
      expect(result.offers.map((offer) => [offer.title, offer.location, offer.postedAt])).toEqual([
        ['Financieel Directeur', 'Bocholt', null],
        ['Finance Business Partner | Genk', 'Genk, Limburg', '2026-11-29'],
        // « Online tot » is the end of the ad, not its date.
        ['Boekhouder', 'Gent', null],
      ]);
      expect(result.offers[0]).toMatchObject({
        externalId: 'job:financieel-directeur-6',
        details: 'Voltijds',
      });
      expect(result.offers[1]!.externalId).toMatch(/^card:[0-9a-f]{8}$/);
    }
  });
});

describe('VVBAD', () => {
  it('keeps the open posts, never the closed ones the list still shows', async () => {
    const { fetch } = fakeNetwork((url) =>
      html(url.search === '?page=0' ? fixtureText('vvbad-page.html') : '<html></html>'),
    );
    const result = await runConnector(vvbadConnector, { fetch, maxPages: 2, now: NOW });
    expect(result.error).toBeNull();
    expect(result.read).toBe(2);
    expect(result.offers).toEqual([
      {
        externalId: 'bibliothecaris-68',
        title: 'Bibliothecaris',
        company: 'Bib Voorbeeld',
        location: null,
        postedAt: '2026-11-24',
        url: 'https://www.vvbad.be/vacatures/bibliothecaris-68',
        description: 'Solliciteren voor 07/12/2026.',
        details: 'Voltijds · Onbepaalde duur',
        contract: 'Voltijds · Onbepaalde duur',
      },
    ]);
  });
});

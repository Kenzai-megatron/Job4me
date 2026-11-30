import { describe, expect, it } from 'vitest';
import { belgianPlace, inBelgium } from '../belgium';
import {
  careerPageOf,
  defaultEmployerName,
  employerPageHost,
  type EmployerPageRef,
  employerPageUrl,
  validEmployerPage,
} from '../employer-pages';
import { fakeNetwork, fixture, json, runConnector } from '../testing';
import { greenhouseConnector, greenhouseText } from './greenhouse';
import { leverConnector } from './lever';
import { belgianFacet, workdayConnector } from './workday';

// The career pages of chosen employers (ADR 0028; docs/SOURCES.md, section 2.6): answers probed
// on 30/11/2026, their markup kept and their contents made up.

const page = (overrides: Partial<EmployerPageRef>): EmployerPageRef => ({
  id: 'p1',
  ats: 'greenhouse',
  name: 'Exemple',
  board: 'exemple',
  instance: null,
  site: null,
  ...overrides,
});

describe('a place in Belgium', () => {
  it('needs a positive sign: the country, a region or a Belgian city', () => {
    for (const place of [
      'Brussels, Belgium',
      'Brussels area, Belgium',
      'Bruxelles',
      'Gent',
      '1000 Bruxelles',
      'Mechelen, Flanders',
      'Ghent, East Flanders, Belgium',
      'Remote, Belgium',
      'Liège, Wallonie',
      'Paris, France; Brussels, Belgium',
      'België',
    ]) {
      expect(inBelgium(place), place).toBe(true);
    }
    for (const place of [
      'Bangalore, India',
      'Remote',
      'Remote, EMEA',
      '2 Locations',
      'Antwerp, NY',
      'Halle, Germany',
      'London, United Kingdom',
      'Luxembourg',
      '',
      null,
    ]) {
      expect(inBelgium(place), String(place)).toBe(false);
    }
  });

  it('keeps the Belgian part of a list of places', () => {
    expect(belgianPlace('Brussels, Belgium; Prague, Czech Republic')).toBe('Brussels, Belgium');
    expect(belgianPlace('Prague, Czech Republic; Gent')).toBe('Gent');
  });
});

describe('the address of a career page', () => {
  it('names the software and the employer, never anything else', () => {
    expect(careerPageOf('https://swift.wd3.myworkdayjobs.com/Join-Swift')).toEqual({
      ats: 'workday',
      board: 'swift',
      instance: 3,
      site: 'Join-Swift',
    });
    expect(
      careerPageOf('https://pwc.wd3.myworkdayjobs.com/fr-FR/Global_Experienced_Careers/job/x'),
    ).toMatchObject({ board: 'pwc', instance: 3, site: 'Global_Experienced_Careers' });
    expect(
      careerPageOf('https://wd5.myworkdaysite.com/en-US/recruiting/gsk/GSKCareers'),
    ).toMatchObject({ ats: 'workday', board: 'gsk', instance: 5, site: 'GSKCareers' });
    expect(careerPageOf('https://job-boards.greenhouse.io/Collibra/jobs/123')).toEqual({
      ats: 'greenhouse',
      board: 'collibra',
      instance: null,
      site: null,
    });
    expect(careerPageOf('https://boards.greenhouse.io/embed/job_board?for=showpad')).toMatchObject({
      ats: 'greenhouse',
      board: 'showpad',
    });
    expect(careerPageOf('https://jobs.lever.co/deliverect/abc')).toMatchObject({
      ats: 'lever',
      board: 'deliverect',
    });
  });

  it('refuses any other address (threat 2)', () => {
    for (const address of [
      'https://evil.example.org/swift.wd3.myworkdayjobs.com/Join-Swift',
      'https://swift.wd3.myworkdayjobs.com.evil.example.org/Join-Swift',
      'https://swift.wd3.myworkdayjobs.com:8443/Join-Swift',
      'https://user:pass@jobs.lever.co/deliverect',
      'https://swift.wd3.myworkdayjobs.com/',
      'https://sw_ift.wd3.myworkdayjobs.com/Join-Swift',
      'https://swift.wd3.myworkdayjobs.com/Join%2FSwift',
      'https://jobs.lever.co/',
      'https://jobs.lever.co/a..b',
      'ftp://jobs.lever.co/deliverect',
      'javascript:alert(1)',
      'pas une adresse',
    ]) {
      expect(careerPageOf(address), address).toBeNull();
    }
  });

  it('builds the only host and address of a page from its checked parts', () => {
    const workday = { ats: 'workday' as const, board: 'swift', instance: 3, site: 'Join-Swift' };
    expect(employerPageHost(workday)).toBe('swift.wd3.myworkdayjobs.com');
    expect(employerPageUrl(workday)).toBe('https://swift.wd3.myworkdayjobs.com/Join-Swift');
    expect(employerPageHost({ ats: 'lever', board: 'x', instance: null, site: null })).toBe(
      'api.lever.co',
    );
    expect(validEmployerPage({ ...workday, site: null })).toBe(false);
    expect(validEmployerPage({ ...workday, board: 'evil.example.org' })).toBe(false);
    expect(validEmployerPage({ ats: 'lever', board: 'x', instance: 3, site: null })).toBe(false);
    expect(
      defaultEmployerName({ ats: 'lever', board: 'acme-belgium', instance: null, site: null }),
    ).toBe('Acme Belgium');
  });
});

describe('Greenhouse', () => {
  it('keeps the offers in Belgium, with their description, and reports the page', async () => {
    const { fetch, calls } = fakeNetwork((url) =>
      url.pathname.endsWith('/jobs')
        ? json(fixture('greenhouse-board.json'))
        : json(fixture('greenhouse-job.json')),
    );
    const result = await runConnector(greenhouseConnector, {
      fetch,
      params: { maxDetails: 1 },
      employerPages: [page({})],
    });
    expect(result.error).toBeNull();
    expect(result.read).toBe(3);
    expect(result.offers.map((offer) => [offer.title, offer.location])).toEqual([
      ['Contrôleur de gestion', 'Brussels, Belgium'],
      ['Financial Analyst', 'Remote, Belgium'],
    ]);
    expect(result.offers[0]).toMatchObject({
      externalId: '7000101',
      company: 'Exemple Software',
      postedAt: '2026-11-12',
      url: 'https://www.example.org/careers/job-listing/?gh_jid=7000101',
    });
    expect(result.offers[0]!.description).toBe(
      'Rejoindre l’équipe Finance Texte fictif : vous suivez les budgets et les prévisions. Excel avancé Français et anglais',
    );
    // One description only, as configured.
    expect(result.offers[1]!.description).toBeNull();
    expect(calls.map((call) => call.url)).toEqual([
      'https://boards-api.greenhouse.io/v1/boards/exemple/jobs',
      'https://boards-api.greenhouse.io/v1/boards/exemple/jobs/7000101',
    ]);
    expect(result.pages.get('p1')).toEqual({ status: 'ok', read: 3, found: 2 });
    expect(result.keywords.every((keyword) => keyword === null)).toBe(true);
  });

  it('reads no description in test mode', async () => {
    const { fetch, calls } = fakeNetwork(() => json(fixture('greenhouse-board.json')));
    await runConnector(greenhouseConnector, {
      fetch,
      trigger: 'test',
      params: { maxDetails: 5 },
      employerPages: [page({})],
    });
    expect(calls).toHaveLength(1);
  });

  it('marks an unknown board, goes on with the next one and stops at a 429', async () => {
    const { fetch, calls } = fakeNetwork((url) =>
      url.pathname.includes('/ghost/')
        ? json({ status: 404, error: 'Job not found' }, 404)
        : url.pathname.includes('/busy/')
          ? json({}, 429)
          : json(fixture('greenhouse-board.json')),
    );
    const result = await runConnector(greenhouseConnector, {
      fetch,
      params: { maxDetails: 0 },
      employerPages: [
        page({ id: 'a', board: 'ghost' }),
        page({ id: 'b', board: 'exemple' }),
        page({ id: 'c', board: 'busy' }),
        page({ id: 'd', board: 'never' }),
      ],
    });
    expect(result.pages.get('a')).toEqual({ status: 'not_found', read: 0, found: 0 });
    expect(result.pages.get('b')).toMatchObject({ status: 'ok', found: 2 });
    expect(result.error).toMatchObject({ code: 'blocked', httpStatus: 429 });
    expect(calls.some((call) => call.url.includes('/never/'))).toBe(false);
    expect(result.offers).toHaveLength(2);
  });

  it('decodes an escaped description without running anything', () => {
    expect(
      greenhouseText(
        '&lt;p&gt;Un &amp;lt;b&amp;gt; texte&lt;/p&gt;&lt;script&gt;x()&lt;/script&gt;',
      ),
    ).toBe('Un <b> texte');
    expect(greenhouseText(null)).toBeNull();
  });
});

describe('Lever', () => {
  it('keeps the postings in Belgium, page by page', async () => {
    const { fetch, calls } = fakeNetwork(() => json(fixture('lever-postings.json')));
    const result = await runConnector(leverConnector, {
      fetch,
      maxPages: 3,
      params: { pageSize: 3 },
      employerPages: [page({ ats: 'lever' })],
    });
    expect(result.error).toBeNull();
    expect(result.offers.map((offer) => [offer.title, offer.location])).toEqual([
      ['Comptable', 'Brussels, Belgium'],
      ['Payroll Officer', 'Remote'],
      ['Comptable', 'Brussels, Belgium'],
      ['Payroll Officer', 'Remote'],
      ['Comptable', 'Brussels, Belgium'],
      ['Payroll Officer', 'Remote'],
    ]);
    expect(result.offers[0]).toMatchObject({
      externalId: '0b5c7a8e-1111-4c3b-9a01-000000000001',
      company: 'Exemple',
      url: 'https://jobs.lever.co/exemple/0b5c7a8e-1111-4c3b-9a01-000000000001',
      description: "Vous tenez la comptabilité fictive d'Exemple.",
      details: 'Full-time · hybrid',
    });
    expect(calls.map((call) => new URL(call.url).search)).toEqual([
      '?mode=json&skip=0&limit=3',
      '?mode=json&skip=3&limit=3',
      '?mode=json&skip=6&limit=3',
    ]);
    expect(result.pages.get('p1')).toEqual({ status: 'ok', read: 9, found: 6 });
  });

  it('stops at a short page', async () => {
    const { fetch, calls } = fakeNetwork(() => json(fixture('lever-postings.json')));
    await runConnector(leverConnector, {
      fetch,
      maxPages: 3,
      params: { pageSize: 50 },
      employerPages: [page({ ats: 'lever' })],
    });
    expect(calls).toHaveLength(1);
  });
});

describe('Workday', () => {
  const swift = page({
    ats: 'workday',
    name: 'Exemple',
    board: 'exemple',
    instance: 3,
    site: 'Exemple-Careers',
  });

  it('finds the place facets in Belgium', () => {
    expect(belgianFacet(fixture<{ facets: unknown[] }>('workday-search.json').facets)).toEqual({
      parameter: 'locations',
      ids: ['8fd1e4099853000000000000000000b1'],
      places: ['Brussels area, Belgium'],
    });
    expect(belgianFacet([])).toBeNull();
    expect(
      belgianFacet([
        {
          facetParameter: 'locations',
          values: [{ descriptor: 'Brussels, Belgium', id: 'a"b' }],
        },
      ]),
    ).toBeNull();
  });

  it('asks for the offers of those places only, then their descriptions', async () => {
    const { fetch, calls } = fakeNetwork((url, call) => {
      if (call.method === 'GET') return json(fixture('workday-job.json'));
      const body = JSON.parse(call.body ?? '{}') as { appliedFacets: Record<string, unknown> };
      return json(
        fixture(
          Object.keys(body.appliedFacets).length === 0
            ? 'workday-search.json'
            : 'workday-search-be.json',
        ),
      );
    });
    const result = await runConnector(workdayConnector, {
      fetch,
      maxPages: 2,
      params: { pageSize: 20, maxDetails: 1 },
      employerPages: [swift],
    });
    expect(result.error).toBeNull();
    expect(calls.map((call) => [call.method, call.url])).toEqual([
      ['POST', 'https://exemple.wd3.myworkdayjobs.com/wday/cxs/exemple/Exemple-Careers/jobs'],
      ['POST', 'https://exemple.wd3.myworkdayjobs.com/wday/cxs/exemple/Exemple-Careers/jobs'],
      [
        'GET',
        'https://exemple.wd3.myworkdayjobs.com/wday/cxs/exemple/Exemple-Careers/job/Brussels-area-Belgium/Controleur-de-gestion_2026-10002',
      ],
    ]);
    expect(JSON.parse(calls[1]!.body!)).toEqual({
      appliedFacets: { locations: ['8fd1e4099853000000000000000000b1'] },
      limit: 20,
      offset: 0,
      searchText: '',
    });
    expect(result.offers).toEqual([
      {
        externalId: 'exemple:Controleur-de-gestion_2026-10002',
        title: 'Contrôleur de gestion',
        company: 'Exemple',
        location: 'Brussels area, Belgium',
        postedAt: '2026-11-19',
        url: 'https://exemple.wd3.myworkdayjobs.com/Exemple-Careers/job/Brussels-area-Belgium/Controleur-de-gestion_2026-10002',
        description: "QUI SOMMES-NOUS Texte fictif : vous pilotez le budget d'Exemple. Excel SAP",
      },
      {
        externalId: 'exemple:Analyste-financier_2026-10004',
        title: 'Analyste financier',
        // "2 Locations": the place of the facet that found it.
        company: 'Exemple',
        location: 'Brussels area, Belgium',
        postedAt: '2026-11-22',
        url: 'https://exemple.wd3.myworkdayjobs.com/Exemple-Careers/job/Brussels-area-Belgium/Analyste-financier_2026-10004',
        description: null,
      },
    ]);
    expect(result.read).toBe(5);
    expect(result.pages.get('p1')).toEqual({ status: 'ok', read: 5, found: 2 });
  });

  it('marks an unknown tenant (422) and never leaves its host', async () => {
    const { fetch, calls } = fakeNetwork(() => json({ errorCode: 'S22' }, 422));
    const result = await runConnector(workdayConnector, {
      fetch,
      params: { pageSize: 20, maxDetails: 0 },
      employerPages: [swift],
    });
    expect(result.pages.get('p1')).toEqual({ status: 'not_found', read: 0, found: 0 });
    expect(result.error).toMatchObject({ code: 'http_error', httpStatus: 422 });
    expect(calls).toHaveLength(1);
  });

  it('keeps by a positive test the first page of a tenant without place facets', async () => {
    const answer = { ...fixture<Record<string, unknown>>('workday-search.json'), facets: [] };
    const { fetch, calls } = fakeNetwork(() => json(answer));
    const result = await runConnector(workdayConnector, {
      fetch,
      params: { pageSize: 20, maxDetails: 0 },
      employerPages: [swift],
    });
    expect(calls).toHaveLength(1);
    expect(result.offers.map((offer) => [offer.title, offer.postedAt])).toEqual([
      ['Contrôleur de gestion', '2026-11-19'],
    ]);
  });
});

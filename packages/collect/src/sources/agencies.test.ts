import { describe, expect, it } from 'vitest';
import { jsStringAt } from '../html';
import { fakeNetwork, fixtureText, html, runConnector } from '../testing';
import { michaelPageConnector } from './michael-page';
import { morganPhilipsConnector } from './morgan-philips';
import { profileGroupConnector } from './profile-group';
import { robertHalfConnector, robertHalfJobs, robertHalfSalary } from './robert-half';

// Recruitment agencies (ADR 0028; docs/SOURCES.md, section 2.5): pages probed on 30/11/2026,
// their markup kept and their contents made up.

/** Monday 30 November 2026, 13:00 in Brussels: after the dates of the fixtures. */
const NOW = new Date('2026-11-30T12:00:00Z');

describe('a JavaScript string literal', () => {
  it('is decoded as data, never run', () => {
    const page = "x = JSON.parse('{\\x22a\\x22:\\x22b\\u002Dc\\/d\\x27e\\\\n\\x22}'); alert(1)";
    const start = page.indexOf("'") + 1;
    expect(jsStringAt(page, start)).toBe('{"a":"b-c/d\'e\\n"}');
    expect(JSON.parse(jsStringAt(page, start)!)).toEqual({ a: "b-c/d'e\n" });
    // An escaped quote does not end it; a literal without its end, or malformed, is refused.
    expect(jsStringAt("\\'a'", 0)).toBe("'a");
    expect(jsStringAt('abc', 0)).toBeNull();
    expect(jsStringAt("\\xZZ'", 0)).toBeNull();
  });
});

describe('Robert Half', () => {
  it('reads the search page of each keyword, any trade, in Belgium only', async () => {
    const { fetch, calls } = fakeNetwork(() => html(fixtureText('roberthalf-page.html')));
    const result = await runConnector(robertHalfConnector, {
      fetch,
      keywords: ['Contrôleur de gestion', 'Développeur web'],
    });
    expect(result.error).toBeNull();
    expect(calls.map((call) => call.url)).toEqual([
      'https://www.roberthalf.com/be/fr/emplois/belgium/controleur-de-gestion',
      'https://www.roberthalf.com/be/fr/emplois/belgium/developpeur-web',
    ]);
    expect(result.keywords.slice(0, 2)).toEqual(['Contrôleur de gestion', 'Contrôleur de gestion']);
    expect(result.read).toBe(6);
    expect(result.offers.slice(0, 2)).toEqual([
      {
        externalId: '000500001-befr',
        title: 'Controleur de gestion',
        company: 'Robert Half',
        location: '1400',
        postedAt: '2026-11-20',
        url: 'https://www.roberthalf.com/be/fr/emploi/belgium/controleur-de-gestion/000500001-befr',
        salary: "jusqu'à 5 000 € par mois",
        description:
          "Pour l'un de ses clients, Robert Half cherche un contrôleur de gestion (texte fictif). Budget Reporting",
        details: 'Temporary · On-site',
        contract: 'Temporary',
      },
      expect.objectContaining({
        title: 'Comptable expérimenté',
        location: 'Verviers 4802',
        salary: '2 500 – 3 500 € par mois',
      }),
    ]);
    expect(result.offers.some((offer) => offer.externalId === '000500003-nlnl')).toBe(false);
  });

  it('skips a keyword without a page, without a failure', async () => {
    const { fetch, calls } = fakeNetwork((url) =>
      url.pathname.endsWith('/inconnu')
        ? html('Not found', 404)
        : html(fixtureText('roberthalf-page.html')),
    );
    const result = await runConnector(robertHalfConnector, {
      fetch,
      keywords: ['inconnu', 'comptable'],
    });
    expect(calls).toHaveLength(2);
    expect(result.error).toBeNull();
    expect(result.warnings).toEqual([]);
    expect(result.offers).toHaveLength(2);
  });

  it('keeps a keyword inside its own path: letters, digits and hyphens only', async () => {
    const { fetch, calls } = fakeNetwork(() => html(fixtureText('roberthalf-page.html')));
    const result = await runConnector(robertHalfConnector, {
      fetch,
      keywords: ['../../en?q=1#x', '***'],
    });
    expect(result.error).toBeNull();
    // Nothing is left of the second one: no request.
    expect(calls.map((call) => call.url)).toEqual([
      'https://www.roberthalf.com/be/fr/emplois/belgium/en-q-1-x',
    ]);
  });

  it('refuses a page that no longer preloads its offers, never "0 offers"', () => {
    expect(() => robertHalfJobs('<html><body>Nouveau gabarit</body></html>')).toThrow(
      'invalid_response',
    );
    expect(() => robertHalfJobs("initialResults = JSON.parse('{\\x22data\\x22")).toThrow(
      'invalid_response',
    );
  });

  it('writes the salary only when it is known', () => {
    expect(
      robertHalfSalary({ payrate_min: '0', payrate_max: '0', payrate_period: 'Yearly' }),
    ).toBeNull();
    expect(
      robertHalfSalary({ payrate_min: 45000, payrate_max: 55000, payrate_period: 'Yearly' }),
    ).toBe('45 000 – 55 000 € par an');
  });
});

describe('Michael Page', () => {
  it('reads the search page of each keyword, French and Dutch tiles, once each', async () => {
    const { fetch, calls } = fakeNetwork(() => html(fixtureText('michaelpage-page.html')));
    const result = await runConnector(michaelPageConnector, {
      fetch,
      maxPages: 1,
      keywords: ['Financial controller'],
    });
    expect(result.error).toBeNull();
    expect(calls.map((call) => call.url)).toEqual([
      'https://www.michaelpage.be/jobs/financial-controller?page=0',
    ]);
    expect(result.read).toBe(2);
    expect(result.offers).toEqual([
      {
        externalId: 'jn-112026-0000001',
        title: 'Finance Officer in English and French',
        company: 'Michael Page',
        location: 'Belgium',
        url: 'https://www.michaelpage.be/job-detail/finance-officer/ref/jn-112026-0000001',
        salary: '2,400€ - 3,000€ per month',
        description: 'A fictitious finance officer job. International work environment · Part time',
        details: 'Permanent · Work from home',
        contract: 'Permanent',
      },
      expect.objectContaining({
        externalId: 'jn-112026-0000002',
        title: 'Financial Controller',
        location: 'Antwerpen',
        url: 'https://www.michaelpage.be/nl/job-detail/financial-controller/ref/jn-112026-0000002',
        contract: 'Vast',
      }),
    ]);
  });

  it('skips a keyword without results (404), without a failure', async () => {
    const { fetch, calls } = fakeNetwork((url) =>
      url.pathname === '/jobs/infirmier'
        ? html('Not found', 404)
        : html(fixtureText('michaelpage-page.html')),
    );
    const result = await runConnector(michaelPageConnector, {
      fetch,
      maxPages: 1,
      keywords: ['Infirmier', 'Financial controller'],
    });
    expect(calls.map((call) => call.url)).toEqual([
      'https://www.michaelpage.be/jobs/infirmier?page=0',
      'https://www.michaelpage.be/jobs/financial-controller?page=0',
    ]);
    expect(result.error).toBeNull();
    expect(result.warnings).toEqual([]);
    expect(result.offers).toHaveLength(2);
  });

  it('stops at an empty page', async () => {
    const { fetch, calls } = fakeNetwork((url) =>
      html(url.search === '?page=0' ? fixtureText('michaelpage-page.html') : '<html></html>'),
    );
    await runConnector(michaelPageConnector, {
      fetch,
      maxPages: 5,
      keywords: ['infirmier'],
    });
    expect(calls).toHaveLength(2);
  });
});

describe('Morgan Philips', () => {
  it('reads every trade, page by page, with the date written « 30-11-26 »', async () => {
    const { fetch } = fakeNetwork(() => html(fixtureText('morganphilips-page.html')));
    const result = await runConnector(morganPhilipsConnector, { fetch, maxPages: 1, now: NOW });
    expect(result.error).toBeNull();
    expect(result.offers).toEqual([
      {
        externalId: '150001',
        title: 'Freelance AML Consultant F/M',
        company: 'Morgan Philips',
        location: 'Brussels',
        postedAt: '2026-11-30',
        url: 'https://jobs2.morganphilips.com/fr-be/freelance-aml-consultant-f-m-brussels-150001/',
        salary: null,
        description: 'Mission fictive dans une banque à Bruxelles...',
        details: 'Interim Management/Freelance',
      },
      expect.objectContaining({
        externalId: '150002',
        location: 'Gent',
        postedAt: '2026-11-27',
        salary: '50 000 € - 60 000 €',
      }),
    ]);
  });
});

describe('Profile Group', () => {
  it('reads the offers preloaded by Next.js, as data, in Belgium only', async () => {
    const { fetch, calls } = fakeNetwork(() => html(fixtureText('profilegroup-page.html')));
    const result = await runConnector(profileGroupConnector, { fetch, now: NOW });
    expect(result.error).toBeNull();
    expect(calls.map((call) => call.url)).toEqual([
      'https://www.profilegroupjobs.com/en/index.aspx',
    ]);
    expect(result.read).toBe(3);
    expect(result.offers).toEqual([
      {
        externalId: '00000000-0000-4000-8000-000000000001',
        title: 'Administration & Accounting Officer – Zaventem',
        company: 'Profile Group',
        location: 'Zaventem 1930',
        postedAt: '2026-11-27',
        url: 'https://www.profilegroupjobs.com/en/vacature/00000000-0000-4000-8000-000000000001/administration--accounting-officer--zaventem/jobs-details.aspx',
        description: 'Un poste fictif en administration et comptabilité.',
      },
      expect.objectContaining({ company: 'Exemple SA', location: 'Etterbeek 1040' }),
    ]);
  });

  it('refuses a page without its data', async () => {
    const { fetch } = fakeNetwork(() => html('<html><body>Autre gabarit</body></html>'));
    const result = await runConnector(profileGroupConnector, { fetch });
    expect(result.error).toMatchObject({ code: 'invalid_response' });
  });
});

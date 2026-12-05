import { describe, expect, it } from 'vitest';
import { fakeNetwork, fixtureText, html, runConnector } from '../testing';
import { linkedinConnector } from './linkedin';

// LinkedIn guest search (docs/SOURCES.md, section 2.2): markup probed on 05/12/2026, contents
// made up.

/** Monday 30 November 2026, 13:00 in Brussels. */
const NOW = new Date('2026-11-30T12:00:00Z');

describe('LinkedIn guest search', () => {
  it('reads the cards, without the tracking query, and counts the incomplete ones', async () => {
    const { fetch, calls } = fakeNetwork(() => html(fixtureText('linkedin-page.html')));
    const result = await runConnector(linkedinConnector, {
      fetch,
      keywords: ['comptable'],
      maxPages: 1,
      maxAgeDays: 7,
      now: NOW,
    });
    expect(result.error).toBeNull();
    expect(calls.map((call) => call.url)).toEqual([
      'https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search?keywords=comptable&location=Brussels%2C+Belgium&f_TPR=r604800&start=0',
    ]);
    expect(result.read).toBe(3);
    expect(result.offers).toEqual([
      {
        externalId: '4100000001',
        title: 'Comptable (H/F/X)',
        company: 'Exemple SA',
        location: 'Bruxelles, Région de Bruxelles-Capitale, Belgique',
        postedAt: '2026-11-27',
        url: 'https://www.linkedin.com/jobs/view/4100000001',
        description: null,
      },
      expect.objectContaining({
        externalId: '4100000002',
        company: 'Démo ASBL',
        postedAt: '2026-11-30',
        url: 'https://www.linkedin.com/jobs/view/4100000002',
      }),
    ]);
  });

  it('goes page by page: every first page, then the second ones, until a short page', async () => {
    const { fetch, calls } = fakeNetwork((url) =>
      url.searchParams.get('start') === '0' ? html(fixtureText('linkedin-page.html')) : html(''),
    );
    const result = await runConnector(linkedinConnector, {
      fetch,
      keywords: ['comptable', 'auditeur'],
      params: { pageSize: 3 },
      maxPages: 3,
      maxAgeDays: null,
      now: NOW,
    });
    expect(result.error).toBeNull();
    expect(
      calls.map((call) => {
        const url = new URL(call.url);
        return `${url.searchParams.get('keywords')}@${url.searchParams.get('start')}`;
      }),
    ).toEqual(['comptable@0', 'auditeur@0', 'comptable@3', 'auditeur@3']);
    expect(calls.some((call) => call.url.includes('f_TPR'))).toBe(false);
  });

  it('stops everything at the first 429', async () => {
    const { fetch, calls } = fakeNetwork(() => html('', 429));
    const result = await runConnector(linkedinConnector, {
      fetch,
      keywords: ['comptable', 'auditeur'],
      maxPages: 3,
      now: NOW,
    });
    expect(result.error).toMatchObject({ code: 'blocked', httpStatus: 429 });
    expect(calls).toHaveLength(1);
    expect(result.offers).toEqual([]);
  });
});

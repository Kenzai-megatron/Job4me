import { z } from 'zod';
import { type Connector, type ConnectorContext, eachKeyword } from '../connector';
import { absoluteLink, parsePage, textOf } from '../html';
import type { RawOffer } from '../offer';
import { keywordSlug, pageOrNothing } from './slugs';

// Michael Page (docs/SOURCES.md, section 2.5): the search page of each priority keyword
// (/jobs/<keyword>, where its search form sends), any trade, page by page from 0. Probed on 30/11
// and 01/12/2026: tiles `<div about="/job-detail/…/ref/<ref>" class="job-tile">`, some in Dutch
// (`/nl/job-detail/…`), title in `.job-title a`, then `.job-location` (often just "Belgium"),
// `.job-contract-type`, `.job-salary`, `.job-nature` and a summary with bullet points; no date. The
// results stray from the keyword (« developpeur »: one developer among six), hence the title
// filter. A keyword without results answers 404 (« infirmier », 01/12/2026): skipped, no failure.
// Personal use only.

const BASE = 'https://www.michaelpage.be';

const params = z.object({});

export function michaelPagePage(html: string, _context: ConnectorContext) {
  const $ = parsePage(html);
  const offers: RawOffer[] = [];
  const seen = new Set<string>();
  $('div.job-tile[about]').each((_index, element) => {
    const tile = $(element);
    const about = tile.attr('about') ?? '';
    const ref = /^\/(?:[a-z]{2}\/)?job-detail\/[^?#]*\/ref\/([a-z0-9-]+)\/?$/i.exec(about)?.[1];
    const url = absoluteLink(about, BASE);
    if (!ref || !url || seen.has(ref)) return;
    seen.add(ref);
    const contract = textOf(tile.find('.job-contract-type'));
    offers.push({
      externalId: ref.toLowerCase(),
      title: textOf(tile.find('.job-title a')),
      // A recruitment agency: its client is not named.
      company: 'Michael Page',
      location: textOf(tile.find('.job-location')) || null,
      url,
      salary: textOf(tile.find('.job-salary')) || null,
      description: [
        textOf(tile.find('.job_advert__job-summary-text')),
        tile
          .find('.job_advert__job-desc-bullet-points li')
          .map((_item, item) => $(item).text().trim())
          .get()
          .join(' · '),
      ]
        .filter(Boolean)
        .join(' '),
      details: [contract, textOf(tile.find('.job-nature'))].filter(Boolean).join(' · ') || null,
      contract: contract || null,
    });
  });
  return { offers, read: seen.size };
}

export const michaelPageConnector: Connector = {
  name: 'michael_page',
  access: 'public_page',
  family: 'keywords',
  keywordLevel: 'priority',
  personalUseOnly: true,
  titleFilter: true,
  hosts: ['www.michaelpage.be'],
  secrets: [],
  params,
  async run(context) {
    await eachKeyword(context, async (keyword) => {
      const slug = keywordSlug(keyword);
      if (slug === '') return;
      for (let number = 0; number < context.maxPages; number += 1) {
        const response = await pageOrNothing(context, `${BASE}/jobs/${slug}?page=${number}`);
        if (response === null) return;
        const page = michaelPagePage(response.text, context);
        context.add(page.offers, page.read);
        if (page.read === 0) break;
      }
    });
  },
};

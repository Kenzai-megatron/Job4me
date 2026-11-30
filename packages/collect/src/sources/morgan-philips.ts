import { z } from 'zod';
import { type Connector, type ConnectorContext } from '../connector';
import { normalizeDate } from '../dates';
import { absoluteLink, parsePage, textOf } from '../html';
import type { RawOffer } from '../offer';

// Morgan Philips (docs/SOURCES.md, section 2.5): its public list of offers in Belgium, every
// trade, page by page from 1. Probed on 30/11/2026: ten `.joblistWrapper` blocks a page, each with
// `.jobTitle h2 a` (link ending in the offer's number), `.search-location`, `.search-salary`,
// `.search-role`, « Publiée le : 30-11-26 » and a teaser in `.jobDescription`. Personal use only.

const BASE = 'https://jobs2.morganphilips.com';

const params = z.object({});

export function morganPhilipsPage(html: string, context: ConnectorContext) {
  const $ = parsePage(html);
  const offers: RawOffer[] = [];
  const seen = new Set<string>();
  $('.joblistWrapper').each((_index, element) => {
    const block = $(element);
    const link = block.find('.jobTitle h2 a').first();
    const url = absoluteLink(link.attr('href'), BASE);
    const number = url ? /-(\d+)\/?$/.exec(new URL(url).pathname)?.[1] : undefined;
    if (!url || !number || seen.has(number)) return;
    seen.add(number);
    const date = block
      .find('.regular-grey-data')
      .map((_item, item) => $(item).text())
      .get()
      .find((text) => /publi/i.test(text));
    const salary = block
      .find('.search-salary')
      .map((_item, item) => $(item).text().trim())
      .get()
      .find((text) => text !== '');
    offers.push({
      externalId: number,
      title: textOf(link),
      company: 'Morgan Philips',
      location: textOf(block.find('.search-location')) || null,
      postedAt: normalizeDate(date?.replace(/\s*:\s*/, ' '), context),
      url,
      salary: salary ?? null,
      description: textOf(block.find('.jobDescription p')),
      details: textOf(block.find('.search-role')) || null,
    });
  });
  return { offers, read: seen.size };
}

export const morganPhilipsConnector: Connector = {
  name: 'morgan_philips',
  access: 'public_page',
  family: 'fixed_list',
  keywordLevel: 'priority',
  personalUseOnly: true,
  titleFilter: true,
  hosts: ['jobs2.morganphilips.com'],
  secrets: [],
  params,
  async run(context) {
    for (let number = 1; number <= context.maxPages; number += 1) {
      const response = await context.http.getText(`${BASE}/fr-be/?page=${number}`);
      const page = morganPhilipsPage(response.text, context);
      context.add(page.offers, page.read);
      if (page.read === 0) break;
    }
  },
};

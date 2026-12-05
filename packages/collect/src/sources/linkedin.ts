import { z } from 'zod';
import type { Connector, ConnectorContext } from '../connector';
import { normalizeDate } from '../dates';
import { asCollectError, type CollectError } from '../errors';
import { parsePage, textOf } from '../html';
import type { RawOffer } from '../offer';

// LinkedIn guest search (docs/SOURCES.md, section 2.2; phase 2, lot 4): the HTML fragments the
// public job search loads while scrolling, without account or cookie. Probed from the home VM on
// 05/12/2026 (`pnpm probe:linkedin`): 200 twice, 10 cards a call, every card with its title,
// employer, place, date, link and URN; `start=0` then `start=10` share no offer, so the pages go
// by tens. No description: the offer is scored on its title. Mehdi's choice despite LinkedIn's
// terms: personal use only, off in commercial mode, 20 s between calls, one attempt, a stop at the
// first 403 or 429 and 24 hours without a call (configuration).

const ENDPOINT = 'https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search';
const SECONDS_A_DAY = 86_400;

const params = z.object({
  location: z.string().min(1).default('Brussels, Belgium'),
  pageSize: z.number().int().positive().default(10),
});

export function linkedinUrl(
  keyword: string,
  start: number,
  location: string,
  maxAgeDays: number | null,
): string {
  const url = new URL(ENDPOINT);
  url.searchParams.set('keywords', keyword.trim());
  url.searchParams.set('location', location);
  if (maxAgeDays !== null) url.searchParams.set('f_TPR', `r${maxAgeDays * SECONDS_A_DAY}`);
  url.searchParams.set('start', String(start));
  return url.toString();
}

/** The offer's own page, without the tracking query: `https://www.linkedin.com/jobs/view/<id>`. */
function offerId(urn: string | undefined, href: string | undefined): string | null {
  const fromUrn = /(\d{6,})$/.exec(urn ?? '')?.[1];
  if (fromUrn) return fromUrn;
  try {
    return href ? (/-(\d{6,})(?:\/|$)/.exec(new URL(href).pathname)?.[1] ?? null) : null;
  } catch {
    return null;
  }
}

export function linkedinPage(html: string, context: ConnectorContext) {
  const $ = parsePage(html);
  const offers: RawOffer[] = [];
  let read = 0;
  $('li').each((_index, element) => {
    read += 1;
    const card = $(element);
    const id = offerId(
      card.find('[data-entity-urn]').first().attr('data-entity-urn'),
      card.find('a[href*="/jobs/view/"]').first().attr('href'),
    );
    const title = textOf(card.find('.base-search-card__title'));
    if (!id || !title) return;
    offers.push({
      externalId: id,
      title,
      company: textOf(card.find('.base-search-card__subtitle')) || null,
      location: textOf(card.find('.job-search-card__location')) || null,
      postedAt: normalizeDate(card.find('time[datetime]').first().attr('datetime'), context),
      url: `https://www.linkedin.com/jobs/view/${id}`,
      description: null,
    });
  });
  return { offers, read };
}

export const linkedinConnector: Connector = {
  name: 'linkedin',
  access: 'linkedin_guest',
  family: 'keywords',
  keywordLevel: 'priority',
  personalUseOnly: true,
  titleFilter: false,
  hosts: ['www.linkedin.com'],
  secrets: [],
  params,
  async run(context) {
    const { location, pageSize } = params.parse(context.params);
    // Page by page (docs/SOURCES.md): every keyword's first page, then the second ones, so that a
    // 429 costs deep pages rather than the last keywords. A 403 or a 429 is fatal: it stops all.
    const finished = new Set<string>();
    let calls = 0;
    let last: CollectError | null = null;
    let failures = 0;
    try {
      for (let page = 0; page < context.maxPages; page += 1) {
        for (const keyword of context.keywords) {
          if (finished.has(keyword)) continue;
          context.searching(keyword);
          calls += 1;
          try {
            const url = linkedinUrl(keyword, page * pageSize, location, context.maxAgeDays);
            const response = await context.http.getText(url);
            const result = linkedinPage(response.text, context);
            context.add(result.offers, result.read);
            if (result.read < pageSize) finished.add(keyword);
          } catch (error) {
            const failure = asCollectError(error);
            if (failure.fatal) throw failure;
            failures += 1;
            last = failure;
            finished.add(keyword);
            context.warn(failure);
          }
        }
      }
    } finally {
      context.searching(null);
    }
    if (last !== null && failures === calls) throw last;
  },
};

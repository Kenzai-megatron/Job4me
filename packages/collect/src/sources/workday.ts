import { z } from 'zod';
import { belgianPlace, inBelgium } from '../belgium';
import { type Connector, eachPage } from '../connector';
import { normalizeDate } from '../dates';
import { employerPageHost } from '../employer-pages';
import { asCollectError } from '../errors';
import { htmlText } from '../html';
import type { RawOffer } from '../offer';

// Workday (docs/SOURCES.md, section 2.6): the API of the career site, one tenant and site per
// employer Mehdi follows, on <tenant>.wd<N>.myworkdayjobs.com only. Not a published API: reserved
// for personal use. Probed on 30/11/2026: POST .../jobs answers {total, jobPostings[], facets[]};
// a posting has title, externalPath, locationsText ("2 Locations" when several) and a relative,
// translated date; the facets name the places with their ids. The search asks first for every
// offer, finds the place facets in Belgium, then reads only those offers, page by page. A job's
// own answer gives its description and start date, read up to the configured number, never in
// test mode. 422: unknown tenant; 404: unknown site.

const params = z.object({
  /** Workday answers at most 20 postings a page. */
  pageSize: z.number().int().min(1).max(20),
  maxDetails: z.number().int().min(0).max(100),
});

const posting = z.object({
  title: z.string(),
  // Appended to the fixed host only: a relative path to a job, nothing else.
  externalPath: z.string().regex(/^\/job\/[^?#\s\\]*$/),
  locationsText: z.string().nullish(),
  postedOn: z.string().nullish(),
});
type Posting = z.infer<typeof posting>;
const search = z.object({
  total: z.number().int().nullish(),
  jobPostings: z.array(posting).nullish(),
  facets: z.array(z.unknown()).nullish(),
});
const detail = z.object({
  jobPostingInfo: z.object({
    jobDescription: z.string().nullish(),
    startDate: z.string().nullish(),
    timeType: z.string().nullish(),
  }),
});

export interface BelgianFacet {
  /** The facet's parameter, as "locations" or "locationCountry". */
  parameter: string;
  ids: string[];
  /** The places these ids name, as "Brussels area, Belgium". */
  places: string[];
}

const PARAMETER = /^[A-Za-z0-9_]{1,64}$/;
const FACET_ID = /^[A-Za-z0-9_-]{1,64}$/;
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

/**
 * The place facets of a search that are in Belgium, by a positive test on their names; a country
 * facet first, else the one naming the most Belgian places. Null when there is none.
 */
export function belgianFacet(facets: readonly unknown[] | null | undefined): BelgianFacet | null {
  const found = new Map<string, { ids: string[]; places: string[] }>();
  const walk = (nodes: unknown, parameter: string | null) => {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes) {
      if (!isRecord(node)) continue;
      const own = typeof node.facetParameter === 'string' ? node.facetParameter : parameter;
      if (Array.isArray(node.values)) {
        walk(node.values, own);
        continue;
      }
      const { descriptor, id } = node;
      if (
        own === null ||
        !PARAMETER.test(own) ||
        !/location|country|site|office|city/i.test(own) ||
        typeof id !== 'string' ||
        !FACET_ID.test(id) ||
        typeof descriptor !== 'string' ||
        !inBelgium(descriptor)
      ) {
        continue;
      }
      const entry = found.get(own) ?? { ids: [], places: [] };
      entry.ids.push(id);
      entry.places.push(descriptor.trim());
      found.set(own, entry);
    }
  };
  walk(facets, null);
  const ranked = [...found.entries()].sort(
    ([a, first], [b, second]) =>
      Number(/country/i.test(b)) - Number(/country/i.test(a)) ||
      second.ids.length - first.ids.length,
  );
  const best = ranked[0];
  return best ? { parameter: best[0], ...best[1] } : null;
}

export const workdayConnector: Connector = {
  name: 'workday',
  access: 'api',
  family: 'fixed_list',
  keywordLevel: 'priority',
  personalUseOnly: true,
  titleFilter: true,
  // Each followed page adds its own host, built from checked parts (ADR 0028).
  hosts: [],
  secrets: [],
  params,
  employerPages: 'workday',
  async run(context) {
    const { pageSize, maxDetails } = params.parse(context.params);
    const details = context.trigger === 'test' ? 0 : maxDetails;
    await eachPage(context, async (page) => {
      const host = `https://${employerPageHost(page)}`;
      const api = `${host}/wday/cxs/${page.board}/${page.site}`;
      const ask = (offset: number, appliedFacets: Record<string, string[]>) =>
        context.http.postJson(
          `${api}/jobs`,
          { appliedFacets, limit: pageSize, offset, searchText: '' },
          search,
        );
      let detailed = 0;
      const offersOf = async (items: readonly Posting[], fallback: string | null) => {
        const offers: RawOffer[] = [];
        for (const item of items) {
          const place = belgianPlace(item.locationsText) ?? fallback;
          if (place === null) continue;
          let description: string | null = null;
          let postedAt = normalizeDate(item.postedOn, context);
          if (detailed < details) {
            detailed += 1;
            try {
              const found = await context.http.getJson(`${api}${item.externalPath}`, detail);
              description = htmlText(found.jobPostingInfo.jobDescription ?? '') || null;
              postedAt = normalizeDate(found.jobPostingInfo.startDate, context) ?? postedAt;
            } catch (error) {
              const failure = asCollectError(error);
              if (failure.fatal) throw failure;
              context.warn(failure);
            }
          }
          offers.push({
            externalId: `${page.board}:${item.externalPath.split('/').at(-1)}`.slice(0, 200),
            title: item.title,
            company: page.name,
            location: place,
            postedAt,
            url: `${host}/${page.site}${item.externalPath}`,
            description,
          });
        }
        return offers;
      };

      const first = await ask(0, {});
      const facet = belgianFacet(first.facets);
      let read = first.jobPostings?.length ?? 0;
      if (facet === null) {
        // No place facet in Belgium: the first page, by a positive test on each place.
        const offers = await offersOf(first.jobPostings ?? [], null);
        context.add(offers, read);
        return { read, found: offers.length };
      }
      // Every offer of these places is in Belgium, even "2 Locations" ones.
      const fallback = facet.places.length === 1 ? facet.places[0]! : 'Belgique';
      let found = 0;
      context.add([], read);
      for (let number = 0; number < context.maxPages; number += 1) {
        const result = await ask(number * pageSize, { [facet.parameter]: facet.ids });
        const items = result.jobPostings ?? [];
        read += items.length;
        const offers = await offersOf(items, fallback);
        found += offers.length;
        context.add(offers, items.length);
        if (items.length < pageSize) break;
      }
      return { read, found };
    });
  },
};

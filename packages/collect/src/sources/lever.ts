import { z } from 'zod';
import { belgianPlace } from '../belgium';
import { type Connector, eachPage } from '../connector';
import { normalizeDate } from '../dates';
import type { RawOffer } from '../offer';
import { cleanLine } from '../text';

// Lever (docs/SOURCES.md, section 2.6): the public postings API, one board per employer Mehdi
// follows. Probed on 30/11/2026: a list of postings with text, categories.location and
// allLocations, country (ISO code), hostedUrl, createdAt (milliseconds) and descriptionPlain; a
// large board weighs several megabytes, so it is read page by page (skip, limit). An unknown
// board answers 404. Only the postings located in Belgium are kept, by a positive test.

const API = 'https://api.lever.co/v0/postings';

const params = z.object({ pageSize: z.number().int().min(1).max(100) });

const posting = z.object({
  id: z.string().min(1),
  text: z.string(),
  hostedUrl: z.string(),
  createdAt: z.number().nullish(),
  country: z.string().nullish(),
  workplaceType: z.string().nullish(),
  categories: z
    .object({
      location: z.string().nullish(),
      allLocations: z.array(z.string()).nullish(),
      commitment: z.string().nullish(),
    })
    .nullish(),
  descriptionPlain: z.string().nullish(),
});
const postings = z.array(posting);
type Posting = z.infer<typeof posting>;

/** The Belgian place of a posting: its country code, else a positive test on its places. */
export function leverPlace(item: Posting): string | null {
  const places = [item.categories?.location, ...(item.categories?.allLocations ?? [])];
  for (const place of places) {
    const found = belgianPlace(place);
    if (found !== null) return found;
  }
  return item.country?.toUpperCase() === 'BE' ? (item.categories?.location ?? 'Belgique') : null;
}

export const leverConnector: Connector = {
  name: 'lever',
  access: 'api',
  family: 'fixed_list',
  keywordLevel: 'priority',
  // The postings API serves the employer's own career page, not a third party's reuse (ADR 0028).
  personalUseOnly: true,
  titleFilter: true,
  hosts: ['api.lever.co'],
  secrets: [],
  params,
  employerPages: 'lever',
  async run(context) {
    const { pageSize } = params.parse(context.params);
    await eachPage(context, async (page) => {
      let read = 0;
      let found = 0;
      for (let number = 0; number < context.maxPages; number += 1) {
        const url = `${API}/${encodeURIComponent(page.board)}?mode=json&skip=${number * pageSize}&limit=${pageSize}`;
        const list = await context.http.getJson(url, postings);
        read += list.length;
        const offers: RawOffer[] = [];
        for (const item of list) {
          const place = leverPlace(item);
          if (place === null) continue;
          offers.push({
            externalId: item.id,
            title: item.text,
            company: page.name,
            location: place,
            postedAt: normalizeDate(item.createdAt ?? null, context),
            url: item.hostedUrl,
            description: item.descriptionPlain ? cleanLine(item.descriptionPlain) : null,
            details:
              [item.categories?.commitment, item.workplaceType]
                .filter((part) => part && part.trim() !== '' && part !== 'unspecified')
                .join(' · ') || null,
          });
        }
        found += offers.length;
        context.add(offers, list.length);
        if (list.length < pageSize) break;
      }
      return { read, found };
    });
  },
};

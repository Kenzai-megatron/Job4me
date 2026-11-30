import { z } from 'zod';
import { belgianPlace } from '../belgium';
import { type Connector, eachPage } from '../connector';
import { normalizeDate } from '../dates';
import { asCollectError } from '../errors';
import { htmlText } from '../html';
import type { RawOffer } from '../offer';

// Greenhouse (docs/SOURCES.md, section 2.6): the public job board API, one board per employer
// Mehdi follows. Probed on 30/11/2026: {jobs[]} with id, title, location.name (several places
// joined by ";"), absolute_url, first_published, company_name; the description only in a job's
// own answer, HTML escaped. Only the offers located in Belgium are kept, by a positive test; their
// descriptions are read one by one, up to the configured number, never in test mode.

const API = 'https://boards-api.greenhouse.io/v1/boards';

const params = z.object({ maxDetails: z.number().int().min(0).max(100) });

const job = z.object({
  id: z.union([z.number(), z.string()]).transform(String),
  title: z.string(),
  absolute_url: z.string(),
  location: z.object({ name: z.string().nullish() }).nullish(),
  first_published: z.string().nullish(),
  updated_at: z.string().nullish(),
  company_name: z.string().nullish(),
});
const board = z.object({ jobs: z.array(job) });
const detail = z.object({ content: z.string().nullish() });

/** The escaped HTML of a description, as plain text. */
export function greenhouseText(content: string | null | undefined): string | null {
  if (!content) return null;
  return htmlText(htmlText(content)) || null;
}

export const greenhouseConnector: Connector = {
  name: 'greenhouse',
  access: 'api',
  family: 'fixed_list',
  keywordLevel: 'priority',
  // The board API serves the employer's own career page, not a third party's reuse (ADR 0028).
  personalUseOnly: true,
  titleFilter: true,
  hosts: ['boards-api.greenhouse.io'],
  secrets: [],
  params,
  employerPages: 'greenhouse',
  async run(context) {
    const { maxDetails } = params.parse(context.params);
    const details = context.trigger === 'test' ? 0 : maxDetails;
    await eachPage(context, async (page) => {
      const base = `${API}/${encodeURIComponent(page.board)}/jobs`;
      const result = await context.http.getJson(base, board);
      const offers: RawOffer[] = [];
      for (const item of result.jobs) {
        const place = belgianPlace(item.location?.name);
        if (place === null) continue;
        let description: string | null = null;
        if (offers.length < details) {
          try {
            const found = await context.http.getJson(
              `${base}/${encodeURIComponent(item.id)}`,
              detail,
            );
            description = greenhouseText(found.content);
          } catch (error) {
            const failure = asCollectError(error);
            if (failure.fatal) throw failure;
            context.warn(failure);
          }
        }
        offers.push({
          externalId: item.id,
          title: item.title,
          company: item.company_name?.trim() || page.name,
          location: place,
          postedAt: normalizeDate(item.first_published ?? item.updated_at, context),
          url: item.absolute_url,
          description,
        });
      }
      context.add(offers, result.jobs.length);
      return { read: result.jobs.length, found: offers.length };
    });
  },
};

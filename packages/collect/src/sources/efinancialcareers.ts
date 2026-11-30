import { z } from 'zod';
import { type Connector, type ConnectorContext, eachKeyword } from '../connector';
import { addDays, localDate, normalizeDate } from '../dates';
import { absoluteLink } from '../html';
import type { RawOffer } from '../offer';
import { query } from './http-query';

// eFinancialCareers (docs/SOURCES.md, section 2.4): a finance niche site, searched by keyword
// around Brussels through the JSON API its own pages call, with the same Origin and Referer.
// Probed on 30/11/2026: {data[], meta} with id, title, companyName, jobLocation.displayName,
// detailsPageUrl (relative), postedDate, salary, positionType, employmentType and the full
// description. Not a published API: reserved for personal use; off by default (decision D2).

const API = 'https://job-search-ui.efinancialcareers.com/v3/efc/jobs/search';
const SITE = 'https://www.efinancialcareers.be';

const params = z.object({
  pageSize: z.number().int().min(1).max(100),
  /** The place as the site understands it: « Brussels, Belgium » (docs/SOURCES.md). */
  location: z.string().min(1).max(100),
});

const job = z.object({
  id: z.string().min(1),
  title: z.string(),
  companyName: z.string().nullish(),
  clientBrandName: z.string().nullish(),
  jobLocation: z.object({ displayName: z.string().nullish() }).nullish(),
  detailsPageUrl: z.string(),
  postedDate: z.string().nullish(),
  salary: z.string().nullish(),
  positionType: z.string().nullish(),
  employmentType: z.string().nullish(),
  description: z.string().nullish(),
});
const page = z.object({
  data: z.array(job).default([]),
  meta: z.object({ pageCount: z.number().int().nullish() }).nullish(),
});

export function efcOffer(item: z.infer<typeof job>, context: ConnectorContext): RawOffer | null {
  const url = absoluteLink(item.detailsPageUrl, SITE);
  if (!url) return null;
  const salary = item.salary && !/^competitive$/i.test(item.salary.trim()) ? item.salary : null;
  return {
    externalId: item.id,
    title: item.title,
    company: item.companyName ?? item.clientBrandName ?? null,
    location: item.jobLocation?.displayName ?? null,
    postedAt: normalizeDate(item.postedDate, context),
    url,
    salary,
    description: item.description ?? null,
    details: [item.positionType, item.employmentType].filter(Boolean).join(' · ') || null,
    contract: item.positionType ?? null,
  };
}

export const efinancialcareersConnector: Connector = {
  name: 'efinancialcareers',
  access: 'api',
  family: 'keywords',
  keywordLevel: 'priority',
  personalUseOnly: true,
  titleFilter: false,
  hosts: ['job-search-ui.efinancialcareers.com'],
  secrets: [],
  params,
  async run(context) {
    const { pageSize, location } = params.parse(context.params);
    const today = localDate(context.now, context.timeZone);
    const cutoff = context.maxAgeDays === null ? null : addDays(today, -context.maxAgeDays);
    await eachKeyword(context, async (keyword) => {
      for (let number = 1; number <= context.maxPages; number += 1) {
        const url = `${API}?${query({
          q: keyword,
          location,
          page: number,
          pageSize,
          currencyCode: 'EUR',
          culture: 'fr',
          radius: context.radiusKm,
          radiusUnit: 'km',
          includeRemote: 'true',
          includeUnspecifiedSalary: 'true',
        })}`;
        // The headers its own pages send: the API answers them only.
        const result = await context.http.getJson(url, page, {
          headers: { Origin: SITE, Referer: `${SITE}/` },
        });
        const offers = result.data
          .map((item) => efcOffer(item, context))
          .filter((offer): offer is RawOffer => offer !== null)
          .filter((offer) => cutoff === null || !offer.postedAt || offer.postedAt >= cutoff);
        context.add(offers, result.data.length);
        if (number >= (result.meta?.pageCount ?? 1) || result.data.length < pageSize) break;
      }
    });
  },
};

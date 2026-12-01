import { z } from 'zod';
import { type Connector, type ConnectorContext, eachKeyword } from '../connector';
import { normalizeDate } from '../dates';
import { CollectError } from '../errors';
import { htmlText, jsStringAt } from '../html';
import { parseJson } from '../http';
import type { RawOffer } from '../offer';
import { keywordSlug, pageOrNothing } from './slugs';

// Robert Half (docs/SOURCES.md, section 2.5): the search page of each priority keyword in Belgium
// (/be/fr/emplois/belgium/<keyword>), any trade; 25 offers at most, with their salary and full
// description, preloaded in `initialResults = JSON.parse('…')`. The string literal is decoded as
// data and never evaluated. Probed on 30/11 and 01/12/2026 (« developpeur »: 16 offers, Software
// Developer first): data.jobs[] with jobtitle, city ("Belgium" when only the postal code is
// known), postalcode, date_posted, payrate_min, payrate_max, payrate_period, emptype, remote,
// description (HTML) and job_detail_url; the results stray from the keyword, hence the title
// filter. Any word answers 200, with no offer when nothing matches (« zzqxw », 01/12/2026); a
// 404 would be skipped all the same. Personal use only.

const BASE = 'https://www.roberthalf.com/be/fr/emplois/belgium';
const MARKER = "initialResults = JSON.parse('";

const params = z.object({});

const amount = z.union([z.string(), z.number()]).nullish();
const job = z.object({
  unique_job_number: z.string().min(1),
  jobtitle: z.string(),
  city: z.string().nullish(),
  postalcode: z.string().nullish(),
  country: z.string().nullish(),
  date_posted: z.string().nullish(),
  payrate_min: amount,
  payrate_max: amount,
  payrate_period: z.string().nullish(),
  emptype: z.string().nullish(),
  remote: z.string().nullish(),
  job_detail_url: z.string(),
  description: z.string().nullish(),
});
type Job = z.infer<typeof job>;
const results = z.object({ data: z.object({ jobs: z.array(job).default([]) }) });

/** The jobs preloaded in a page; an invalid response when the page no longer holds them. */
export function robertHalfJobs(html: string): Job[] {
  const start = html.indexOf(MARKER);
  if (start < 0) throw new CollectError('invalid_response');
  const literal = jsStringAt(html, start + MARKER.length);
  if (literal === null) throw new CollectError('invalid_response');
  return parseJson(literal, results).data.jobs;
}

const PERIODS: Record<string, string> = {
  monthly: 'par mois',
  yearly: 'par an',
  weekly: 'par semaine',
  daily: 'par jour',
  hourly: "de l'heure",
};

/** "2 500 – 3 500 € par mois", "jusqu'à 5 000 € par mois", or null when unknown. */
export function robertHalfSalary(
  item: Pick<Job, 'payrate_min' | 'payrate_max' | 'payrate_period'>,
) {
  const format = (value: number) =>
    new Intl.NumberFormat('fr-BE').format(value).replace(/\s/gu, ' ');
  const min = Number(item.payrate_min ?? 0) || 0;
  const max = Number(item.payrate_max ?? 0) || 0;
  if (max <= 0) return null;
  const period = PERIODS[(item.payrate_period ?? '').toLowerCase()] ?? '';
  const range =
    min > 0 && min < max ? `${format(min)} – ${format(max)} €` : `jusqu'à ${format(max)} €`;
  return `${range} ${period}`.trim();
}

export function robertHalfOffer(item: Job, context: ConnectorContext): RawOffer {
  const city = item.city && item.city.toLowerCase() !== 'belgium' ? item.city : null;
  const postal = item.postalcode && /^\d{4}$/.test(item.postalcode) ? item.postalcode : null;
  const title = item.jobtitle.trim();
  return {
    externalId: item.unique_job_number,
    // Some titles are written in lower case: the first letter goes up.
    title: title.charAt(0).toUpperCase() + title.slice(1),
    // A recruitment agency: its client is not named.
    company: 'Robert Half',
    location: [city, postal].filter(Boolean).join(' ') || 'Belgique',
    postedAt: normalizeDate(item.date_posted, context),
    url: item.job_detail_url,
    salary: robertHalfSalary(item),
    description: htmlText(item.description ?? '') || null,
    details: [item.emptype, item.remote].filter(Boolean).join(' · ') || null,
    contract: item.emptype ?? null,
  };
}

export const robertHalfConnector: Connector = {
  name: 'robert_half',
  access: 'public_page',
  family: 'keywords',
  keywordLevel: 'priority',
  personalUseOnly: true,
  titleFilter: true,
  hosts: ['www.roberthalf.com'],
  secrets: [],
  params,
  async run(context) {
    await eachKeyword(context, async (keyword) => {
      const slug = keywordSlug(keyword);
      if (slug === '') return;
      const response = await pageOrNothing(context, `${BASE}/${slug}`);
      if (response === null) return;
      const jobs = robertHalfJobs(response.text);
      context.add(
        // Belgium's page: an offer of another country is not kept.
        jobs
          .filter((item) => !item.country || item.country.toUpperCase() === 'BE')
          .map((item) => robertHalfOffer(item, context)),
        jobs.length,
      );
    });
  },
};

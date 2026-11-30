import { z } from 'zod';
import { type Connector, type ConnectorContext } from '../connector';
import { normalizeDate } from '../dates';
import { CollectError } from '../errors';
import { absoluteLink, scriptData } from '../html';
import { parseJson } from '../http';
import type { RawOffer } from '../offer';

// Profile Group (docs/SOURCES.md, section 2.5): its home page of offers, read in the data Next.js
// preloads (`<script id="__NEXT_DATA__">`), as data, never run. Probed on 30/11/2026:
// props.pageProps.request.pageData.result[] with jobTitle, customerName, location and its
// address, url, publishedDate, shortDescription and positionOpeningId; the six newest offers of
// some thirty, read twice a week. Personal use only.

const BASE = 'https://www.profilegroupjobs.com';

const params = z.object({});

const address = z
  .object({
    city: z.string().nullish(),
    postalCode: z.string().nullish(),
    country: z.object({ code: z.string().nullish() }).nullish(),
  })
  .nullish();
const job = z.object({
  positionOpeningId: z.string().min(1),
  jobTitle: z.string(),
  customerName: z.string().nullish(),
  location: z.string().nullish(),
  locationAddress: address,
  url: z.string(),
  publishedDate: z.string().nullish(),
  shortDescription: z.string().nullish(),
});
const nextData = z.object({
  props: z.object({
    pageProps: z.object({
      request: z.object({ pageData: z.object({ result: z.array(job).default([]) }) }),
    }),
  }),
});

export function profileGroupPage(html: string, context: ConnectorContext) {
  const data = scriptData(html, '__NEXT_DATA__');
  if (data === '') throw new CollectError('invalid_response');
  const jobs = parseJson(data, nextData).props.pageProps.request.pageData.result;
  const offers: RawOffer[] = [];
  for (const item of jobs) {
    const country = item.locationAddress?.country?.code;
    const url = absoluteLink(item.url, BASE);
    if ((country && country.toUpperCase() !== 'BE') || !url) continue;
    const postal = item.locationAddress?.postalCode;
    offers.push({
      externalId: item.positionOpeningId,
      title: item.jobTitle,
      company: item.customerName ?? null,
      location:
        [
          item.locationAddress?.city ?? item.location,
          postal && /^\d{4}$/.test(postal) ? postal : null,
        ]
          .filter(Boolean)
          .join(' ') || null,
      postedAt: normalizeDate(item.publishedDate, context),
      url,
      description: item.shortDescription ?? null,
    });
  }
  return { offers, read: jobs.length };
}

export const profileGroupConnector: Connector = {
  name: 'profile_group',
  access: 'public_page',
  family: 'fixed_list',
  keywordLevel: 'priority',
  personalUseOnly: true,
  titleFilter: true,
  hosts: ['www.profilegroupjobs.com'],
  secrets: [],
  params,
  async run(context) {
    const response = await context.http.getText(`${BASE}/en/index.aspx`);
    const page = profileGroupPage(response.text, context);
    context.add(page.offers, page.read);
  },
};

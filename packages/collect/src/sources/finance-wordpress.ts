import { z } from 'zod';
import { type Connector, type ConnectorContext } from '../connector';
import { normalizeDate } from '../dates';
import { absoluteLink, parsePage, textOf } from '../html';
import type { RawOffer } from '../offer';
import { fold } from '../text';

// finance-vacatures.be and financejobsbelgium.be (docs/SOURCES.md, section 2.4): two finance niche
// sites on the same WordPress theme (« pxp »). Probed on 30/11/2026: the listing is
// /finance-jobs/ on the first and /finance-vacatures/ on the second (the notes had them the
// other way round), about a hundred cards on one page. A few cards are the site's own offers
// (/job/<slug>/); most link to an aggregator's tracking address (jobviewtrack.com): such an offer
// is known by its title, employer and place. Public pages: personal use; off by default.

const params = z.object({});

/** A short and stable name for a card known only by its words (FNV-1a, 32 bits, hex). */
function fingerprint(text: string): string {
  let hash = 0x811c9dc5;
  for (const char of text) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export function pxpPage(html: string, base: string, context: ConnectorContext) {
  const $ = parsePage(html);
  const offers: RawOffer[] = [];
  const seen = new Set<string>();
  let read = 0;
  $('[class*="pxp-jobs-card-"].pxp-has-shadow').each((_index, element) => {
    const card = $(element);
    const link = card.find('a[class*="-title"]').first();
    const url = absoluteLink(link.attr('href'), base);
    const title = textOf(link);
    if (!url || title === '') return;
    read += 1;
    const company = textOf(card.find('[class*="-company"]').not('[class*="-company-logo"]'));
    const location = textOf(card.find('[class*="-location"]'));
    // « 28/11/2026 door », « November 29, 2026 door »; « Online tot: … » is no posting date.
    const dated = card.find('[class*="-date"]').first().clone();
    dated.find('span').remove();
    const date = textOf(dated);
    const own = /^\/job\/([a-z0-9-]+)\/?$/.exec(new URL(url).pathname)?.[1];
    const id = own ? `job:${own}` : `card:${fingerprint(fold(`${title}|${company}|${location}`))}`;
    if (seen.has(id)) return;
    seen.add(id);
    offers.push({
      externalId: id,
      title,
      company: company || null,
      location: location || null,
      postedAt: /^online/i.test(date) ? null : normalizeDate(date, context),
      url,
      details: textOf(card.find('[class*="-type"]')) || null,
    });
  });
  return { offers, read };
}

function wordpressConnector(name: string, host: string, path: string): Connector {
  const base = `https://${host}`;
  return {
    name,
    access: 'public_page',
    family: 'fixed_list',
    keywordLevel: 'priority',
    personalUseOnly: true,
    titleFilter: true,
    hosts: [host],
    secrets: [],
    params,
    async run(context) {
      const response = await context.http.getText(`${base}${path}`);
      const page = pxpPage(response.text, base, context);
      context.add(page.offers, page.read);
    },
  };
}

export const financeVacaturesConnector = wordpressConnector(
  'finance_vacatures',
  'www.finance-vacatures.be',
  '/finance-jobs/',
);
export const financeJobsBelgiumConnector = wordpressConnector(
  'financejobs_belgium',
  'www.financejobsbelgium.be',
  '/finance-vacatures/',
);

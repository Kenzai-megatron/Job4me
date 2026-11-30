import { z } from 'zod';
import { belgianPlace } from '../belgium';
import { type Connector, type ConnectorContext } from '../connector';
import { localDate } from '../dates';
import { absoluteLink, parsePage, textOf } from '../html';
import type { RawOffer } from '../offer';

// EU Careers, EPSO (docs/SOURCES.md, section 2.1): the posts of the European institutions, page
// by page from 0. Probed on 30/11/2026: twenty `.eujmp-vacancy-result` blocks a page, with the
// institution and the closing date (`<time datetime>`) on top, the title link, then the kind of
// post, the grade and the place (after the location icon). Kept: temporary and contract staff in
// Belgium, still open; seconded national experts must already be civil servants. The nationality
// of a member state is required: said in the description for the scoring. Personal use only.

const BASE = 'https://eu-careers.europa.eu';

const params = z.object({});

/** Seconded national experts must already be civil servants of a member state. */
const SECONDED =
  /seconded national expert|expert national detache|gedetacheerd nationaal deskundige/i;

export function euCareersPage(html: string, context: ConnectorContext) {
  const $ = parsePage(html);
  const today = localDate(context.now, context.timeZone);
  const offers: RawOffer[] = [];
  let read = 0;
  $('.eujmp-vacancy-result').each((_index, element) => {
    const block = $(element);
    const link = block.find('a.eujmp-vacancy-result__title').first();
    const url = absoluteLink(link.attr('href'), BASE);
    if (!url) return;
    read += 1;
    const top = block.find('.eujmp-vacancy-result__top-meta li');
    const closing = block.find('time').first().attr('datetime') ?? null;
    const closes = closing ? localDate(new Date(closing), context.timeZone) : null;
    const bottom = block
      .find('.eujmp-vacancy-result__bottom-meta li')
      .map((_item, item) => $(item).text().trim())
      .get()
      .filter((text) => text !== '');
    const place = belgianPlace(
      block.find('.eujmp-vacancy-result__location-icon').first().parent().text().trim(),
    );
    const kind = bottom[0] ?? '';
    // Closed, abroad, or for civil servants only: read, not kept.
    if ((closes !== null && closes < today) || place === null || SECONDED.test(kind)) return;
    const slug = new URL(url).pathname.replace(/^\/jobs\//, '').replace(/_[a-z]{2}$/, '');
    offers.push({
      externalId: slug,
      title: textOf(link),
      company: textOf(top.first()) || null,
      location: place,
      postedAt: null,
      url,
      description: [
        'Nationalité d’un État membre de l’Union européenne exigée.',
        closes ? `Candidatures jusqu’au ${closes.split('-').reverse().join('/')}.` : '',
      ]
        .filter(Boolean)
        .join(' '),
      details: bottom.filter((text) => text !== place).join(' · ') || null,
      contract: /contract staff|agent contractuel/i.test(kind)
        ? 'Contrat à durée déterminée'
        : null,
    });
  });
  return { offers, read };
}

export const euCareersConnector: Connector = {
  name: 'eu_careers',
  access: 'public_page',
  family: 'fixed_list',
  keywordLevel: 'priority',
  personalUseOnly: true,
  titleFilter: true,
  hosts: ['eu-careers.europa.eu'],
  secrets: [],
  params,
  async run(context) {
    for (let number = 0; number < context.maxPages; number += 1) {
      const response = await context.http.getText(`${BASE}/jobs_en?page=${number}`);
      const page = euCareersPage(response.text, context);
      context.add(page.offers, page.read);
      if (page.read === 0) break;
    }
  },
};

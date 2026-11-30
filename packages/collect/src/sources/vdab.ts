import { z } from 'zod';
import { type Connector, type ConnectorContext, eachKeyword } from '../connector';
import { addDays, localDate, normalizeDate } from '../dates';
import { CollectError } from '../errors';
import { absoluteLink, parsePage, textOf } from '../html';
import type { RawOffer } from '../offer';
import { fold } from '../text';

// VDAB (docs/SOURCES.md, section 2.1): the public « jobs voor … » pages, one a priority keyword,
// 28 offers each. Probed on 30/11/2026: `.product-tile` cards with the title, « <strong>employer
// </strong> voor een job in <strong>COMMUNE</strong> », tags, the date in `time[datetime]` and a
// teaser. The VDAB sends an unknown page to a neighbouring one with a 301 (controleur-de-gestion
// to « controleur », overhead cranes): the redirect is never followed, the keyword has no page.
// Personal use only.

const BASE = 'https://www.vdab.be/vindeenjob';

const params = z.object({});

/** "Business controller" becomes "business-controller", the address of its page. */
export function vdabSlug(keyword: string): string {
  return fold(keyword)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function vdabPage(html: string, context: ConnectorContext) {
  const $ = parsePage(html);
  const offers: RawOffer[] = [];
  const seen = new Set<string>();
  $('.product-tile').each((_index, element) => {
    const tile = $(element);
    const href = tile.find('a.product-link').first().attr('href') ?? '';
    const number = /\/vindeenjob\/vacatures\/(\d+)/.exec(href)?.[1];
    if (!number || seen.has(number)) return;
    seen.add(number);
    // The link carries template parameters ({trefwoordparam}): the bare address of the offer.
    const url = absoluteLink(href.split('?')[0], 'https://www.vdab.be');
    if (!url) return;
    const where = tile.find('.location-job strong');
    offers.push({
      externalId: number,
      title: textOf(tile.find('.product-title')),
      company: where.length > 1 ? textOf(where.first()) : null,
      location: where.length > 1 ? textOf(where.last()) : textOf(where) || null,
      postedAt: normalizeDate(tile.find('time').first().attr('datetime'), context),
      url,
      description: textOf(tile.find('.product-description')),
      details:
        tile
          .find('.job-tag')
          .map((_item, item) => $(item).text().trim())
          .get()
          .filter(Boolean)
          .join(' · ') || null,
    });
  });
  return { offers, read: seen.size };
}

export const vdabConnector: Connector = {
  name: 'vdab',
  access: 'public_page',
  family: 'keywords',
  keywordLevel: 'priority',
  personalUseOnly: true,
  titleFilter: false,
  hosts: ['www.vdab.be'],
  secrets: [],
  params,
  async run(context) {
    const today = localDate(context.now, context.timeZone);
    const cutoff = context.maxAgeDays === null ? null : addDays(today, -context.maxAgeDays);
    await eachKeyword(context, async (keyword) => {
      const slug = vdabSlug(keyword);
      if (slug === '') return;
      let response;
      try {
        response = await context.http.getText(`${BASE}/jobs/${slug}`, { redirects: 'stop' });
      } catch (error) {
        // No page for this keyword: nothing to read, not a failure of the source.
        if (
          error instanceof CollectError &&
          error.code === 'http_error' &&
          error.httpStatus === 404
        ) {
          context.log.info('no VDAB page for a keyword');
          return;
        }
        throw error;
      }
      if (response.status !== 200) {
        context.log.info({ status: response.status }, 'VDAB page of a keyword sent elsewhere');
        return;
      }
      const page = vdabPage(response.text, context);
      const recent = page.offers.filter(
        (offer) => cutoff === null || !offer.postedAt || offer.postedAt >= cutoff,
      );
      context.add(recent, page.read);
    });
  },
};

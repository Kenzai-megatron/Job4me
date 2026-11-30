import { z } from 'zod';
import { type Connector, type ConnectorContext } from '../connector';
import { absoluteLink, parsePage, textOf } from '../html';
import type { RawOffer } from '../offer';

// talent.brussels (docs/SOURCES.md, section 2.1): the posts of the Brussels regional bodies, page
// by page from 0. Probed on 30/11/2026: still served in Drupal's debug mode (`<!-- THEME DEBUG -->`
// between the tags: comments are removed before reading); `ul.job-list li .info-job` with the
// link, the title in `field--name-title`, the reference in `p.req`, the body in `p.division` and
// its logo; each post listed in French and in Dutch: the French ones are kept. No place but
// Brussels, no date. Personal use only.

const BASE = 'https://www.talent.brussels';

const params = z.object({});

export function talentBrusselsPage(html: string, _context: ConnectorContext) {
  // Drupal's debug comments around every tag: gone before reading.
  const $ = parsePage(html.replace(/<!--[\s\S]*?-->/g, ''));
  const offers: RawOffer[] = [];
  const seen = new Set<string>();
  $('.info-job').each((_index, element) => {
    const card = $(element);
    const href = card.find('a').first().attr('href') ?? '';
    const url = absoluteLink(href, BASE);
    const number = /-(\d+)\/?$/.exec(href)?.[1];
    if (!url || !number || seen.has(number)) return;
    seen.add(number);
    // The Dutch version of a post is the same post: the French one is kept.
    if (!href.startsWith('/fr/')) return;
    offers.push({
      externalId: number,
      title: textOf(card.find('.field--name-title')),
      company:
        card.find('img').first().attr('alt')?.trim() || textOf(card.find('p.division')) || null,
      location: 'Bruxelles',
      postedAt: null,
      url,
      details: textOf(card.find('p.req')) || null,
    });
  });
  return { offers, read: seen.size };
}

export const talentBrusselsConnector: Connector = {
  name: 'talent_brussels',
  access: 'public_page',
  family: 'fixed_list',
  keywordLevel: 'priority',
  personalUseOnly: true,
  titleFilter: true,
  hosts: ['www.talent.brussels'],
  secrets: [],
  params,
  async run(context) {
    for (let number = 0; number < context.maxPages; number += 1) {
      const response = await context.http.getText(`${BASE}/fr/offres-d-emploi?page=${number}`);
      const page = talentBrusselsPage(response.text, context);
      context.add(page.offers, page.read);
      if (page.read === 0) break;
    }
  },
};

import { z } from 'zod';
import { type Connector, type ConnectorContext } from '../connector';
import { localDate, normalizeDate } from '../dates';
import { absoluteLink, parsePage, textOf } from '../html';
import type { RawOffer } from '../offer';

// VVBAD (docs/SOURCES.md, section 2.7): the network of libraries, archives and documentation in
// Flanders, a niche site. Probed on 30/11/2026: `<a class="card-teaser" href="/vacatures/…"
// data-created="<unix time>">` with the title, « Solliciteren voor: AAAA-MM-JJ » (the closing
// date) and « employer • hours • duration ». The list keeps closed posts: they are set aside.
// Public pages: personal use; off by default (decision D2).

const BASE = 'https://www.vvbad.be';

const params = z.object({});

export function vvbadPage(html: string, context: ConnectorContext) {
  const $ = parsePage(html);
  const today = localDate(context.now, context.timeZone);
  const offers: RawOffer[] = [];
  const seen = new Set<string>();
  $('a.card-teaser[href^="/vacatures/"]').each((_index, element) => {
    const card = $(element);
    const href = card.attr('href') ?? '';
    const url = absoluteLink(href, BASE);
    const slug = /^\/vacatures\/([a-z0-9-]+)\/?$/.exec(href)?.[1];
    if (!url || !slug || seen.has(slug)) return;
    seen.add(slug);
    const closes = /(\d{4}-\d{2}-\d{2})/.exec(textOf(card.find('.card-teaser__subtitle')))?.[1];
    if (closes && closes < today) return;
    const parts = textOf(card.find('.card-teaser__description'))
      .split('•')
      .map((part) => part.trim())
      .filter(Boolean);
    const created = Number(card.attr('data-created'));
    offers.push({
      externalId: slug,
      title: textOf(card.find('.card-teaser__title')),
      company: parts[0] ?? null,
      location: null,
      postedAt: Number.isFinite(created) && created > 0 ? normalizeDate(created, context) : null,
      url,
      description: closes ? `Solliciteren voor ${closes.split('-').reverse().join('/')}.` : '',
      details: parts.slice(1).join(' · ') || null,
      contract: parts.slice(1).join(' · ') || null,
    });
  });
  return { offers, read: seen.size };
}

export const vvbadConnector: Connector = {
  name: 'vvbad',
  access: 'public_page',
  family: 'fixed_list',
  keywordLevel: 'priority',
  personalUseOnly: true,
  titleFilter: true,
  hosts: ['www.vvbad.be'],
  secrets: [],
  params,
  async run(context) {
    for (let number = 0; number < context.maxPages; number += 1) {
      const response = await context.http.getText(`${BASE}/vacatures?page=${number}`);
      const page = vvbadPage(response.text, context);
      context.add(page.offers, page.read);
      if (page.read === 0) break;
    }
  },
};

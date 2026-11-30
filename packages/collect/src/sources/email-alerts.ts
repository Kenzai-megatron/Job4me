import { createHash } from 'node:crypto';
import { load } from 'cheerio';
import type { Connector } from '../connector';
import { localDate } from '../dates';
import { SourceSkipped } from '../errors';
import type { RawOffer } from '../offer';

// The e-mail alerts (docs/SOURCES.md, section 2.8; ADR 0025): the clean way to the closed sites.
// Mehdi subscribes with his alias (+offres); the worker reads only those mails, through the
// Gmail API in read-only mode, and hands them over here. Only the links to an offer of the site
// that sent the alert are taken, their text as the title; the mail itself is never kept.
// To refine on the first real alert of each site (the fiche says so).

/** A mail of the alias, as the worker read it: never stored. */
export interface AlertMessage {
  from: string;
  subject: string;
  date: Date;
  html: string | null;
  text: string | null;
}

/** The alerts of the alias, read by the worker with the read-only scope. */
export interface MailboxReader {
  read(): Promise<AlertMessage[]>;
}

interface Site {
  name: string;
  /** The sender's and the links' domain: « indeed. » covers be.indeed.com and indeed.fr. */
  domain: string;
  /** What the path of an offer looks like, when the fiche says it; otherwise the domain decides. */
  offer?: RegExp;
}

const SITES: readonly Site[] = [
  { name: 'linkedin', domain: 'linkedin.com', offer: /^\/(comm\/)?jobs\/view\/\d+/ },
  { name: 'indeed', domain: 'indeed.' },
  { name: 'jobat', domain: 'jobat.be' },
  { name: 'stepstone', domain: 'stepstone.be' },
  { name: 'glassdoor', domain: 'glassdoor.' },
  { name: 'monster', domain: 'monster.' },
];

/** Links that lead elsewhere than an offer: the account, the alert itself, the site's help. */
const UTILITY_PATH =
  /(unsubscribe|desinscri|uitschrijv|preferen|setting|parametre|account|compte|login|signin|privacy|help|aide|support|alert|notification|search|recherche|zoek)/i;
/** Words of buttons, not of a job's title (French, Dutch, English). */
const BUTTON_TEXT =
  /^(voir|postuler|se d[ée]sinscrire|g[ée]rer|modifier|plus d|toutes? les|view|see|apply|more|unsubscribe|manage|edit|all jobs|bekijk|solliciteer|uitschrijven|beheren|meer)/i;
const TRACKING = /^(utm_|trk|tracking|refid|ref$|src$|from$|campaign|mcid|cid$|lipi)/i;

function hostMatches(host: string, domain: string): boolean {
  if (domain.endsWith('.')) return host.startsWith(domain) || host.includes(`.${domain}`);
  return host === domain || host.endsWith(`.${domain}`);
}

/** The site of a sender (« jobalerts-noreply@linkedin.com »), if Job4me knows it. */
export function siteOfSender(from: string): Site | null {
  const address = /<([^>]+)>/.exec(from)?.[1] ?? from;
  const host = address.split('@')[1]?.trim().toLowerCase() ?? '';
  return SITES.find((site) => hostMatches(host, site.domain)) ?? null;
}

function stableId(site: Site, url: URL): string {
  if (site.name === 'linkedin') {
    const id = /\/jobs\/view\/(\d+)/.exec(url.pathname)?.[1];
    if (id) return `linkedin-${id}`;
  }
  const jk = url.searchParams.get('jk');
  if (site.name === 'indeed' && jk) return `indeed-${jk}`;
  return `${site.name}-${createHash('sha256').update(url.href).digest('hex').slice(0, 24)}`;
}

/** The link as stored: an offer's canonical address, without the tracking of the mail. */
function canonical(site: Site, url: URL): URL {
  if (site.name === 'linkedin') {
    const id = /\/jobs\/view\/(\d+)/.exec(url.pathname)?.[1];
    if (id) return new URL(`https://www.linkedin.com/jobs/view/${id}`);
  }
  const clean = new URL(url.href);
  clean.hash = '';
  for (const name of [...clean.searchParams.keys()]) {
    if (TRACKING.test(name)) clean.searchParams.delete(name);
  }
  return clean;
}

/**
 * The offers of one alert: each link to an offer of the sender's site, its text between 6 and
 * 140 characters and not a button's, once per offer. Company and place stay unknown (« ? »).
 */
export function parseAlert(
  message: AlertMessage,
  timeZone: string,
): { offers: RawOffer[]; links: number } {
  const site = siteOfSender(message.from);
  if (!site || !message.html) return { offers: [], links: 0 };
  const $ = load(message.html);
  const seen = new Set<string>();
  const offers: RawOffer[] = [];
  let links = 0;
  $('a[href]').each((_, element) => {
    let url: URL;
    try {
      url = new URL($(element).attr('href') ?? '');
    } catch {
      return;
    }
    if (url.protocol !== 'https:' || !hostMatches(url.hostname.toLowerCase(), site.domain)) return;
    if (url.pathname.length <= 1 || UTILITY_PATH.test(url.pathname)) return;
    if (site.offer && !site.offer.test(url.pathname)) return;
    const title = $(element).text().replace(/\s+/g, ' ').trim();
    if (title.length < 6 || title.length > 140 || BUTTON_TEXT.test(title)) return;
    links += 1;
    const id = stableId(site, url);
    if (seen.has(id)) return;
    seen.add(id);
    offers.push({
      externalId: id,
      title,
      company: null,
      location: null,
      postedAt: localDate(message.date, timeZone),
      url: canonical(site, url).href,
      description: null,
      details: null,
    });
  });
  return { offers, links };
}

export const emailAlertsConnector: Connector = {
  name: 'email_alerts',
  access: 'email_alert',
  family: 'fixed_list',
  keywordLevel: 'full',
  // Mehdi's own mail, read with his consent: not a public page.
  personalUseOnly: false,
  titleFilter: true,
  hosts: [],
  secrets: [],
  async run(context) {
    // Without the read-only scope granted on purpose, nothing is read: skipped, not « 0 offers ».
    if (!context.mailbox) throw new SourceSkipped('no_mailbox');
    for (const message of await context.mailbox.read()) {
      const { offers, links } = parseAlert(message, context.timeZone);
      context.add(offers, links);
    }
  },
};

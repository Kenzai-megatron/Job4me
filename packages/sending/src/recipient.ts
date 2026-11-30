// The recipient of an application by mail (ADR 0024): taken from the offer's text by this code,
// never proposed by the AI, and its domain must be the employer's. A free mailbox, or any doubt,
// leaves the decision to Mehdi.

const ADDRESS =
  /[a-z0-9][a-z0-9._%+-]{0,63}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}/gi;

/** Addresses that never take an application: automatic senders, unreachable domains. */
const UNUSABLE_LOCAL = /^(no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|abuse)$/;
const UNUSABLE_DOMAIN = /(^|\.)(invalid|localhost)$/;

/** Legal forms and filler words that say nothing of the employer's name. */
const COMPANY_NOISE = new Set([
  'sa',
  'nv',
  'srl',
  'sprl',
  'bv',
  'bvba',
  'scrl',
  'cvba',
  'asbl',
  'vzw',
  'sas',
  'sarl',
  'gmbh',
  'ag',
  'ltd',
  'llc',
  'inc',
  'plc',
  'group',
  'groupe',
  'groep',
  'belgium',
  'belgique',
  'belgie',
  'benelux',
  'international',
  'the',
  'les',
  'de',
  'du',
  'des',
  'la',
  'le',
  'et',
  'and',
  'en',
]);

/** The addresses an offer's text gives, in order, once each, without automatic senders. */
export function extractAddresses(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(ADDRESS)) {
    const address = match[0].toLowerCase().replace(/\.+$/, '');
    const [local = '', domain = ''] = address.split('@');
    if (UNUSABLE_LOCAL.test(local) || UNUSABLE_DOMAIN.test(domain)) continue;
    if (!found.includes(address)) found.push(address);
  }
  return found;
}

function words(value: string): string[] {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** The name a domain registers: « jobs.exemple-retail.be » gives « exemple-retail ». */
function registered(domain: string): string {
  const labels = domain.split('.');
  return labels.length >= 2 ? (labels[labels.length - 2] ?? '') : domain;
}

/**
 * Whether a domain is the employer's: its registered name is the employer's whole name, or its
 * brand, the first word of the name once legal forms are set aside (« Colruyt Group » gives
 * « colruyt »). A word further in the name proves nothing: « retail-partners.be » is not
 * « Exemple Retail ».
 */
export function domainMatchesCompany(domain: string, company: string): boolean {
  const name = words(company).filter((word) => !COMPANY_NOISE.has(word));
  const brand = name[0];
  if (!brand) return false;
  const label = registered(domain.toLowerCase());
  const flat = label.replace(/-/g, '');
  if (flat === name.join('') || flat === brand) return true;
  return brand.length >= 3 && label.split('-')[0] === brand;
}

export type RecipientReason = 'company_domain' | 'free_mail' | 'other_domain' | 'none';

export interface RecipientChoice {
  /** The address retained, or null: then the application goes through the site. */
  address: string | null;
  reason: RecipientReason;
  /** Every usable address of the offer, for Mehdi to see. */
  candidates: string[];
}

/**
 * The employer's address first; failing one, a single other address, which then needs Mehdi's
 * approval (free mailbox, or a domain that is not the employer's).
 */
export function chooseRecipient(
  text: string,
  company: string | null,
  freeMailDomains: readonly string[],
): RecipientChoice {
  const candidates = extractAddresses(text);
  const domainOf = (address: string) => address.split('@')[1] ?? '';
  const own = company
    ? candidates.find((address) => domainMatchesCompany(domainOf(address), company))
    : undefined;
  if (own) return { address: own, reason: 'company_domain', candidates };
  const [first] = candidates;
  if (!first) return { address: null, reason: 'none', candidates };
  const free = freeMailDomains.includes(domainOf(first));
  return { address: first, reason: free ? 'free_mail' : 'other_domain', candidates };
}

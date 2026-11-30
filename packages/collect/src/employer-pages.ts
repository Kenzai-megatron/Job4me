import type { EmployerPageAts, EmployerPageStatus } from '@job4me/contracts';
import { titleCase } from './text';

// The career pages of chosen employers (docs/SOURCES.md, section 2.6; ADR 0028): one connector per
// recruitment software, one identifier per employer. The identifier is read from the address of the
// career page, which the server never opens; every request goes to the software's own API host,
// built from parts checked by strict patterns (phase 7 plan, section 11, threat 2).

/** A page as the connectors receive it. */
export interface EmployerPageRef {
  id: string;
  ats: EmployerPageAts;
  name: string;
  /** Greenhouse and Lever: the board's name; Workday: the tenant. */
  board: string;
  /** Workday only: N of its wdN server. */
  instance: number | null;
  /** Workday only: the career site. */
  site: string | null;
}

/** What a connector found at a page, stored with it for the Sources screen. */
export interface EmployerPageOutcome {
  status: EmployerPageStatus;
  read: number;
  found: number;
}

export type EmployerPageParts = Pick<EmployerPageRef, 'ats' | 'board' | 'instance' | 'site'>;

/** A host label: lower case letters, digits and inner hyphens. */
const BOARD = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** A Workday site: letters, digits, "_" and "-", as in "Join-Swift" or "Global_Experienced_Careers". */
const SITE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/;
/** "fr-FR", "en-US", "nl": the language part of a Workday address. */
const LOCALE = /^[a-z]{2}(?:-[A-Z]{2})?$/;

/** True when every part fits its software's pattern: checked again before any request. */
export function validEmployerPage(page: EmployerPageParts): boolean {
  if (!BOARD.test(page.board)) return false;
  if (page.ats === 'workday') {
    return (
      page.instance !== null &&
      Number.isInteger(page.instance) &&
      page.instance >= 1 &&
      page.instance <= 999 &&
      page.site !== null &&
      SITE.test(page.site)
    );
  }
  return page.instance === null && page.site === null;
}

/** The only host a page may reach: fixed by its software, never taken from an address. */
export function employerPageHost(page: EmployerPageParts): string {
  switch (page.ats) {
    case 'workday':
      return `${page.board}.wd${page.instance}.myworkdayjobs.com`;
    case 'greenhouse':
      return 'boards-api.greenhouse.io';
    case 'lever':
      return 'api.lever.co';
  }
}

/** The public address of the career page, for Mehdi to open. */
export function employerPageUrl(page: EmployerPageParts): string {
  switch (page.ats) {
    case 'workday':
      return `https://${employerPageHost(page)}/${page.site}`;
    case 'greenhouse':
      return `https://job-boards.greenhouse.io/${page.board}`;
    case 'lever':
      return `https://jobs.lever.co/${page.board}`;
  }
}

/** "deloitte-be" becomes "Deloitte Be": the name shown until Mehdi gives one. */
export function defaultEmployerName(page: EmployerPageParts): string {
  return titleCase(page.board.replace(/-/g, ' '));
}

function parts(ats: EmployerPageAts, board: string, instance: number | null, site: string | null) {
  const page = { ats, board: board.toLowerCase(), instance, site };
  return validEmployerPage(page) ? page : null;
}

/**
 * The employer page behind the address of a career page, read and never opened:
 * - `https://<tenant>.wd<N>.myworkdayjobs.com/[<language>/]<site>[/…]`;
 * - `https://wd<N>.myworkdaysite.com/[<language>/]recruiting/<tenant>/<site>[/…]`;
 * - `https://boards.greenhouse.io/<board>`, `https://job-boards.greenhouse.io/<board>` or
 *   `https://boards.greenhouse.io/embed/job_board?for=<board>`;
 * - `https://jobs.lever.co/<board>[/…]`.
 * Anything else is null.
 */
export function careerPageOf(address: string): EmployerPageParts | null {
  let url: URL;
  try {
    url = new URL(address.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username !== '' || url.password !== '' || url.port !== '') return null;
  const host = url.hostname.toLowerCase();
  const path = url.pathname.split('/').filter((segment) => segment !== '');
  const withoutLocale = path[0] !== undefined && LOCALE.test(path[0]) ? path.slice(1) : path;

  const workday = /^([a-z0-9-]+)\.wd(\d{1,3})\.myworkdayjobs\.com$/.exec(host);
  if (workday) {
    const site = withoutLocale[0];
    return site ? parts('workday', workday[1]!, Number(workday[2]), site) : null;
  }
  const workdaySite = /^wd(\d{1,3})\.myworkdaysite\.com$/.exec(host);
  if (workdaySite) {
    const [recruiting, tenant, site] = withoutLocale;
    if (recruiting !== 'recruiting' || !tenant || !site) return null;
    return parts('workday', tenant, Number(workdaySite[1]), site);
  }
  if (host === 'boards.greenhouse.io' || host === 'job-boards.greenhouse.io') {
    if (path[0] === 'embed') {
      const board = url.searchParams.get('for');
      return board ? parts('greenhouse', board, null, null) : null;
    }
    return path[0] ? parts('greenhouse', path[0], null, null) : null;
  }
  if (host === 'jobs.lever.co') {
    return path[0] ? parts('lever', path[0], null, null) : null;
  }
  return null;
}

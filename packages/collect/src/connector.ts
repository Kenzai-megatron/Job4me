import type {
  EmployerPageAts,
  KeywordLevel,
  PassTrigger,
  SourceAccess,
  SourceFamily,
} from '@job4me/contracts';
import type { Logger } from '@job4me/logger';
import type { ZodType } from 'zod';
import { asCollectError, type CollectError } from './errors';
import type { PoliteClient } from './http';
import type { RawOffer } from './offer';
import type { EmployerPageOutcome, EmployerPageRef } from './employer-pages';
import type { MailboxReader } from './sources/email-alerts';

// The contract of a connector (docs/SOURCES.md, section 1.2; ADR 0013). A connector hands over
// each page of results as it reads it, so that a source stopped by its budget or by a 429 still
// gives what it has read. Its pauses, budget, retries and pages are in the configuration
// (collect.sources.<name>).

export interface ConnectorContext {
  trigger: PassTrigger;
  /** Keywords of the source's level, a single one in test mode, none for a fixed-list source. */
  keywords: readonly string[];
  baseCity: string | null;
  basePostalCode: string | null;
  radiusKm: number;
  /** Result pages to read per keyword: one in test mode. */
  maxPages: number;
  http: PoliteClient;
  /** Only the secrets this connector declares, all present (otherwise it is skipped). */
  secrets: Readonly<Record<string, string>>;
  /** The city of the configuration, for the sites searched by city name (StepStone, Talent.com). */
  area: { name: string; lat: number; lon: number };
  /**
   * Centre of the searches around a point (the Forem): the profile's base city once found in the
   * localities (ADR 0017), the configured area otherwise.
   */
  center: { name: string; lat: number; lon: number };
  /** Ads older than this are neither asked for nor kept; null: no limit. */
  maxAgeDays: number | null;
  /** The source's own values from the configuration (collect.sources.<name>.params). */
  params: Readonly<Record<string, string | number | boolean>>;
  now: Date;
  timeZone: string;
  signal: AbortSignal;
  log: Logger;
  /** A page of results: its offers, and how many ads were read on it before any filter. */
  add(offers: readonly RawOffer[], readCount?: number): void;
  /**
   * The keyword whose search gives the next offers (ADR 0028), set by `eachKeyword`; null between
   * searches and for a source without keywords. The first keyword to give a posting stays its own.
   */
  searching(keyword: string | null): void;
  /** A failure that does not stop the source, such as one keyword out of ten. */
  warn(error: CollectError): void;
  /** Searches left on a rationed source (SerpApi), stored with its settings. */
  reportQuota(remaining: number): void;
  /**
   * The alerts of Mehdi's alias (ADR 0025): given to the e-mail alerts' source only, and only
   * once the read-only access to the mailbox is granted.
   */
  mailbox?: MailboxReader;
  /**
   * The career pages of the source's software that Mehdi follows and keeps on (ADR 0028): given
   * to the career-page sources only, every one checked against its software's patterns.
   */
  employerPages?: readonly EmployerPageRef[];
  /** What the source found at one of those pages, stored with it for the Sources screen. */
  reportPage?(id: string, outcome: EmployerPageOutcome): void;
}

export interface Connector {
  name: string;
  access: SourceAccess;
  family: SourceFamily;
  keywordLevel: KeywordLevel;
  /** LinkedIn guest and every public page: switched off in commercial mode (ADR 0014). */
  personalUseOnly: boolean;
  /** The profile's title filter applies (OR searches, fixed lists), never on precise sources. */
  titleFilter: boolean;
  /** Exact HTTPS hosts the connector may reach. */
  hosts: readonly string[];
  /** Names of the secrets it needs; without them it is "skipped, key missing". */
  secrets: readonly string[];
  /** The shape of collect.sources.<name>.params, checked at start-up. */
  params?: ZodType;
  /** The recruitment software whose followed career pages this source reads (ADR 0028). */
  employerPages?: EmployerPageAts;
  run(context: ConnectorContext): Promise<void>;
}

/**
 * Runs `visit` for each keyword. A failing keyword is recorded and the next one tried; a 403, a
 * 429, a host outside the list or the end of the budget stops everything. When every keyword
 * fails, the source fails with the last error.
 */
export async function eachKeyword(
  context: ConnectorContext,
  visit: (keyword: string) => Promise<void>,
): Promise<void> {
  let last: CollectError | null = null;
  let failures = 0;
  try {
    for (const keyword of context.keywords) {
      context.searching(keyword);
      try {
        await visit(keyword);
      } catch (error) {
        const failure = asCollectError(error);
        if (failure.fatal) throw failure;
        failures += 1;
        last = failure;
        context.warn(failure);
      }
    }
  } finally {
    context.searching(null);
  }
  if (last !== null && failures === context.keywords.length) throw last;
}

/** A career page that no longer answers at its address: its software does not know it. */
const UNKNOWN_PAGE = new Set([404, 410, 422]);

/**
 * Runs `visit` for each followed career page, and stores what it found there. A page unknown to
 * its software (404, 410, or 422 for an unknown Workday tenant) or failing is recorded and the
 * next one tried; a 403, a 429, a host outside the list or the end of the budget stops
 * everything. When every page fails, the source fails with the last error.
 */
export async function eachPage(
  context: ConnectorContext,
  visit: (page: EmployerPageRef) => Promise<{ read: number; found: number }>,
): Promise<void> {
  const pages = context.employerPages ?? [];
  let last: CollectError | null = null;
  let failures = 0;
  for (const page of pages) {
    try {
      const { read, found } = await visit(page);
      context.reportPage?.(page.id, { status: 'ok', read, found });
    } catch (error) {
      const failure = asCollectError(error);
      if (failure.fatal) throw failure;
      failures += 1;
      last = failure;
      context.reportPage?.(page.id, {
        status:
          failure.code === 'http_error' && UNKNOWN_PAGE.has(failure.httpStatus ?? 0)
            ? 'not_found'
            : 'failed',
        read: 0,
        found: 0,
      });
      context.warn(failure);
    }
  }
  if (last !== null && failures === pages.length) throw last;
}

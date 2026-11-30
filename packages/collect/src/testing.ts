import { readFileSync } from 'node:fs';
import { createLogger } from '@job4me/logger';
import type { Connector, ConnectorContext } from './connector';
import { employerPageHost, type EmployerPageOutcome, type EmployerPageRef } from './employer-pages';
import type { CollectError } from './errors';
import { type FetchLike, PoliteClient } from './http';
import type { RawOffer } from './offer';

// Tests only: a fake network and a connector run without the database, as the orchestrator
// would run it. No request ever leaves the machine.

export interface Call {
  url: string;
  method: string;
  body: string | undefined;
  headers: Record<string, string>;
}

/** Answers by route; every call is recorded. */
export function fakeNetwork(route: (url: URL, call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetch: FetchLike = async (url, init) => {
    const call: Call = {
      url,
      method: init.method ?? 'GET',
      body: typeof init.body === 'string' ? init.body : undefined,
      headers: (init.headers ?? {}) as Record<string, string>,
    };
    calls.push(call);
    return route(new URL(url), call);
  };
  return { calls, fetch };
}

export const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });

/** A test answer kept next to the connectors, anonymized (ADR 0015), as text. */
export function fixtureText(name: string): string {
  return readFileSync(new URL(`./sources/fixtures/${name}`, import.meta.url), 'utf8');
}

/** The same, parsed as JSON. */
export function fixture<T = unknown>(name: string): T {
  return JSON.parse(fixtureText(name)) as T;
}

export const html = (body: string, status = 200) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8' } });

export const TEST_HTTP = {
  userAgent: 'Mozilla/5.0 (test) Chrome/142.0.0.0',
  acceptLanguage: 'fr-BE,fr;q=0.9,nl;q=0.8,en;q=0.7',
  timeoutMs: 2000,
  maxResponseBytes: 5_242_880,
  maxRedirects: 3,
  retryBaseMs: 1,
};

export interface RunOptions {
  fetch: FetchLike;
  keywords?: string[];
  params?: Record<string, string | number | boolean>;
  secrets?: Record<string, string>;
  maxPages?: number;
  maxAgeDays?: number | null;
  radiusKm?: number;
  trigger?: ConnectorContext['trigger'];
  now?: Date;
  /** The HTTP settings of the configuration, for a run against a real site. */
  http?: typeof TEST_HTTP;
  /** The base city of the profile, for the searches around a point. */
  center?: { name: string; lat: number; lon: number };
  /** The career pages a career-page source reads (ADR 0028). */
  employerPages?: EmployerPageRef[];
}

/** Runs a connector on the fake network and returns what it handed over. */
export async function runConnector(connector: Connector, options: RunOptions) {
  const offers: RawOffer[] = [];
  const warnings: CollectError[] = [];
  let read = 0;
  let quota: number | null = null;
  // The keyword of each offer handed over, in order (ADR 0028).
  const keywords: Array<string | null> = [];
  let searching: string | null = null;
  const signal = new AbortController().signal;
  const pages = new Map<string, EmployerPageOutcome>();
  const http = new PoliteClient({
    source: connector.name,
    hosts: [...connector.hosts, ...(options.employerPages ?? []).map(employerPageHost)],
    pauseMs: 0,
    retries: 0,
    http: options.http ?? TEST_HTTP,
    signal,
    fetch: options.fetch,
    sleep: () => Promise.resolve(),
  });
  const context: ConnectorContext = {
    trigger: options.trigger ?? 'manual',
    keywords: options.keywords ?? ['comptable'],
    baseCity: null,
    basePostalCode: null,
    radiusKm: options.radiusKm ?? 40,
    maxPages: options.maxPages ?? 1,
    http,
    secrets: options.secrets ?? {},
    area: { name: 'Bruxelles', lat: 50.8467, lon: 4.3517 },
    center: options.center ?? { name: 'Bruxelles', lat: 50.8467, lon: 4.3517 },
    maxAgeDays: options.maxAgeDays === undefined ? null : options.maxAgeDays,
    params: options.params ?? {},
    // Monday 23 November 2026, 10:00 in Brussels.
    now: options.now ?? new Date('2026-11-23T09:00:00Z'),
    timeZone: 'Europe/Brussels',
    signal,
    log: createLogger({ name: 'test', level: 'silent' }),
    add(list, count) {
      offers.push(...list);
      keywords.push(...list.map(() => searching));
      read += count ?? list.length;
    },
    searching(keyword) {
      searching = keyword;
    },
    warn(error) {
      warnings.push(error);
    },
    reportQuota(remaining) {
      quota = remaining;
    },
    ...(options.employerPages
      ? {
          employerPages: options.employerPages,
          reportPage(id: string, outcome: EmployerPageOutcome) {
            pages.set(id, outcome);
          },
        }
      : {}),
  };
  let error: unknown = null;
  try {
    await connector.run(context);
  } catch (caught) {
    error = caught;
  }
  return { offers, keywords, read, warnings, quota, error, pages, requests: http.requestCount };
}

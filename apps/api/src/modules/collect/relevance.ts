import { fold } from '@job4me/collect';
import type { Settings } from '@job4me/config';
import type {
  KeywordRelevance,
  KeywordsRelevanceResponse,
  RelevanceFlag,
  RelevanceWeek,
} from '@job4me/contracts';
import {
  alias,
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  min,
  ne,
  schema,
  type SQL,
  sql,
  type Transaction,
} from '@job4me/db';
import { weekStart } from '@job4me/plans';

// Relevance by source and keyword (phase 7 plan, section 3; ADR 0028). An announcement counts for a
// source, a week or a keyword when the filter keeps it and its posting at that source was first
// seen then; "of 80 or more" reads the score in force (scoring.alert.threshold). Every query runs
// under row-level security for the signed-in account, and filters on it too.

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

const postings = schema.jobOffers;
const offers = schema.offers;
const scores = schema.offerScores;

/** The Mondays that start the weeks shown, the current week first. */
export function weekStarts(now: Date, weeks: number, timeZone: string): Date[] {
  const starts = [weekStart(now, timeZone)];
  while (starts.length < weeks) {
    starts.push(weekStart(new Date(starts.at(-1)!.getTime() - HOUR_MS), timeZone));
  }
  return starts;
}

/** The local date of a moment, YYYY-MM-DD. */
function dayOf(date: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

const timestamp = (date: Date) => sql`${date.toISOString()}::timestamptz`;

/** The counts of the kept announcements of a selection, by score. */
function counts(threshold: number) {
  // Announcements that a single source carries: what Mehdi would lose by switching it off.
  const other = alias(schema.jobOffers, 'other');
  const alone = sql`(select count(distinct ${other.source}) from ${schema.jobOffers} ${sql.identifier('other')} where ${other.offerId} = ${offers.id}) = 1`;
  return {
    kept: sql<number>`count(distinct ${offers.id})::int`,
    scored: sql<number>`count(distinct ${offers.id}) filter (where ${scores.score} is not null)::int`,
    top: sql<number>`count(distinct ${offers.id}) filter (where ${scores.score} >= ${threshold})::int`,
    topOnly: sql<number>`count(distinct ${offers.id}) filter (where ${scores.score} >= ${threshold} and ${alone})::int`,
  };
}

/** The kept announcements of the account whose posting was first seen since `since`. */
function keptSince(userId: string, since: Date, ...more: SQL[]) {
  return and(
    eq(postings.userId, userId),
    isNull(offers.excludedReason),
    gte(postings.firstSeenAt, since),
    ...more,
  );
}

export interface SourceRelevance {
  scored: number;
  top: number;
  topOnly: number;
  weeks: RelevanceWeek[];
}

export interface SourceFigures {
  relevance: Map<string, SourceRelevance>;
  /** Per source: running for the flag's whole period, and its offers of 80 or more over it. */
  flagFor(source: string, active: boolean): RelevanceFlag | null;
}

/**
 * Each source's relevance over the window of the Sources screen, week by week, and its flag
 * (decision D4): an active source running for `flagDays` that brought fewer than `minTop` offers
 * of 80 or more over that time.
 */
export async function sourceFigures(
  tx: Transaction,
  settings: Settings,
  userId: string,
  now: Date,
): Promise<SourceFigures> {
  const { relevance: config } = settings.collect;
  const threshold = settings.scoring.alert.threshold;
  const timeZone = settings.collect.schedule.timeZone;
  const starts = weekStarts(now, config.weeks, timeZone);
  const select = counts(threshold);

  const windowStart = new Date(now.getTime() - settings.collect.runs.windowDays * DAY_MS);
  const totals = await tx
    .select({ source: postings.source, ...select })
    .from(postings)
    .innerJoin(offers, eq(offers.id, postings.offerId))
    .leftJoin(scores, eq(scores.offerId, offers.id))
    .where(keptSince(userId, windowStart))
    .groupBy(postings.source);

  // The week of a posting: the index of the latest Monday before its first sight. Grouped by
  // position, since the week's expression carries parameters.
  const cases = starts.map(
    (start, index) =>
      sql`when ${postings.firstSeenAt} >= ${timestamp(start)} then ${sql.raw(String(index))}`,
  );
  const week = sql<number>`(case ${sql.join(cases, sql` `)} end)`;
  const weekly = await tx
    .select({ source: postings.source, week, ...select })
    .from(postings)
    .innerJoin(offers, eq(offers.id, postings.offerId))
    .leftJoin(scores, eq(scores.offerId, offers.id))
    .where(keptSince(userId, starts.at(-1)!))
    .groupBy(sql`1`, sql`2`);

  const flagSince = new Date(now.getTime() - config.flagDays * DAY_MS);
  const recent = await tx
    .select({ source: postings.source, top: select.top })
    .from(postings)
    .innerJoin(offers, eq(offers.id, postings.offerId))
    .leftJoin(scores, eq(scores.offerId, offers.id))
    .where(keptSince(userId, flagSince))
    .groupBy(postings.source);
  // Running for the whole period: a scheduled or manual run that read something, that long ago.
  const runs = schema.sourceRuns;
  const running = await tx
    .select({ source: runs.source })
    .from(runs)
    .where(
      and(
        eq(runs.userId, userId),
        ne(runs.trigger, 'test'),
        inArray(runs.status, ['succeeded', 'partial']),
      ),
    )
    .groupBy(runs.source)
    .having(sql`min(${runs.createdAt}) <= ${timestamp(flagSince)}`);

  const relevance = new Map<string, SourceRelevance>();
  const entry = (source: string) => {
    let found = relevance.get(source);
    if (!found) {
      found = {
        scored: 0,
        top: 0,
        topOnly: 0,
        weeks: starts.map((start, index) => ({
          start: dayOf(start, timeZone),
          current: index === 0,
          kept: 0,
          scored: 0,
          top: 0,
          topOnly: 0,
        })),
      };
      relevance.set(source, found);
    }
    return found;
  };
  for (const row of totals) {
    Object.assign(entry(row.source), { scored: row.scored, top: row.top, topOnly: row.topOnly });
  }
  for (const row of weekly) {
    const slot = entry(row.source).weeks[Number(row.week)];
    if (slot)
      Object.assign(slot, {
        kept: row.kept,
        top: row.top,
        scored: row.scored,
        topOnly: row.topOnly,
      });
  }
  const tops = new Map(recent.map((row) => [row.source, row.top]));
  const longRunning = new Set(running.map((row) => row.source));
  return {
    relevance,
    flagFor(source, active) {
      const top = tops.get(source) ?? 0;
      if (!active || !longRunning.has(source) || top >= config.minTop) return null;
      return { days: config.flagDays, minTop: config.minTop, top };
    },
  };
}

/** An empty relevance, for a source that brought nothing yet. */
export function emptyRelevance(settings: Settings, now: Date): SourceRelevance {
  const timeZone = settings.collect.schedule.timeZone;
  return {
    scored: 0,
    top: 0,
    topOnly: 0,
    weeks: weekStarts(now, settings.collect.relevance.weeks, timeZone).map((start, index) => ({
      start: dayOf(start, timeZone),
      current: index === 0,
      kept: 0,
      scored: 0,
      top: 0,
      topOnly: 0,
    })),
  };
}

/**
 * What each validated keyword of the profile brought over the weeks shown (ADR 0028), and its
 * flag: present for `flagDays` once the measure has begun, without `minTop` offers of 80 or more
 * over that time. Keywords compare without case or accents.
 */
export async function keywordFigures(
  tx: Transaction,
  settings: Settings,
  userId: string,
  now: Date,
): Promise<KeywordsRelevanceResponse> {
  const { relevance: config } = settings.collect;
  const threshold = settings.scoring.alert.threshold;
  const timeZone = settings.collect.schedule.timeZone;
  const starts = weekStarts(now, config.weeks, timeZone);
  const since = starts.at(-1)!;
  const flagSince = new Date(now.getTime() - config.flagDays * DAY_MS);
  const select = counts(threshold);
  const key = sql<string>`lower(${postings.keyword})`;

  const keywords = await tx
    .select({
      id: schema.searchKeywords.id,
      keyword: schema.searchKeywords.keyword,
      language: schema.searchKeywords.language,
      priority: schema.searchKeywords.priority,
      createdAt: schema.searchKeywords.createdAt,
    })
    .from(schema.searchKeywords)
    .where(
      and(eq(schema.searchKeywords.userId, userId), eq(schema.searchKeywords.status, 'validated')),
    )
    .orderBy(
      desc(schema.searchKeywords.priority),
      asc(schema.searchKeywords.createdAt),
      asc(schema.searchKeywords.id),
    );
  const window = await tx
    .select({
      key,
      kept: select.kept,
      scored: select.scored,
      top: select.top,
      sources: sql<string[]>`array_agg(distinct ${postings.source} order by ${postings.source})`,
    })
    .from(postings)
    .innerJoin(offers, eq(offers.id, postings.offerId))
    .leftJoin(scores, eq(scores.offerId, offers.id))
    .where(keptSince(userId, since, isNotNull(postings.keyword)))
    .groupBy(sql`1`);
  const recent = await tx
    .select({ key, top: select.top })
    .from(postings)
    .innerJoin(offers, eq(offers.id, postings.offerId))
    .leftJoin(scores, eq(scores.offerId, offers.id))
    .where(keptSince(userId, flagSince, isNotNull(postings.keyword)))
    .groupBy(sql`1`);
  const [first] = await tx
    .select({ at: min(postings.firstSeenAt) })
    .from(postings)
    .where(and(eq(postings.userId, userId), isNotNull(postings.keyword)));
  const measuredSince = first?.at ?? null;

  // Rows keyed by the folded keyword: two spellings that differ by accents only are one keyword.
  const byKey = new Map<
    string,
    { kept: number; scored: number; top: number; sources: Set<string> }
  >();
  for (const row of window) {
    const folded = fold(row.key);
    const found = byKey.get(folded) ?? { kept: 0, scored: 0, top: 0, sources: new Set() };
    found.kept += row.kept;
    found.scored += row.scored;
    found.top += row.top;
    for (const source of Array.isArray(row.sources) ? row.sources : []) found.sources.add(source);
    byKey.set(folded, found);
  }
  const recentTop = new Map<string, number>();
  for (const row of recent) {
    const folded = fold(row.key);
    recentTop.set(folded, (recentTop.get(folded) ?? 0) + row.top);
  }

  // The measure began with the first posting stored with its keyword: before, nothing is known.
  const measured = (createdAt: Date) =>
    measuredSince !== null &&
    Math.max(createdAt.getTime(), measuredSince.getTime()) <= flagSince.getTime();
  const result: KeywordRelevance[] = keywords.map((keyword) => {
    const folded = fold(keyword.keyword);
    const figures = byKey.get(folded);
    const top = recentTop.get(folded) ?? 0;
    return {
      id: keyword.id,
      keyword: keyword.keyword,
      language: keyword.language,
      priority: keyword.priority,
      brought: figures?.kept ?? 0,
      scored: figures?.scored ?? 0,
      top: figures?.top ?? 0,
      sources: [...(figures?.sources ?? [])].sort(),
      flag:
        measured(keyword.createdAt) && top < config.minTop
          ? { days: config.flagDays, minTop: config.minTop, top }
          : null,
    };
  });
  return {
    since: dayOf(since, timeZone),
    weeks: config.weeks,
    measuredSince: measuredSince ? measuredSince.toISOString() : null,
    keywords: result,
  };
}

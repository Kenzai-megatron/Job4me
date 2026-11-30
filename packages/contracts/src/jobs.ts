// Background jobs the API asks the worker to run (pg-boss queues).
export const QUEUES = {
  pushTest: 'push_test',
  maintenancePurge: 'maintenance_purge',
  keywordsPropose: 'keywords_propose',
  /** Every day: one pass per account, with the sources due that day (ADR 0013). */
  collectSchedule: 'collect_schedule',
  /** One collection pass (scheduled, manual or test), one source at a time. */
  collectPass: 'collect_pass',
  /** The deterministic filter again on every offer of an account, its criteria changed. */
  offersScreen: 'offers_screen',
  /** The scoring by Claude after a pass, when switched on (phase 3 plan, sections 7 bis and 8). */
  offersAiScore: 'offers_ai_score',
  /** The measure of the reference set (phase 3 plan, section 9). */
  scoringBenchmark: 'scoring_benchmark',
  /** The letter and the mail of a dossier written by Claude, then checked (phase 4, lot 4). */
  dossierWrite: 'dossier_write',
  /** Every minute: the due mails of each account leave, every rule checked again (ADR 0024). */
  sendingTick: 'sending_tick',
  /** Every Monday morning: the numbers of the week that ended, on the phone (ADR 0025). */
  summaryWeekly: 'summary_weekly',
  /** Monday at 00:00: the offers of 80 or more that waited, proposed within the new quota. */
  offersPropose: 'offers_propose',
  /** The reply of the Premium coach to one message of Mehdi (ADR 0027). */
  coachReply: 'coach_reply',
  /** An interview preparation, a follow-up draft or a strategy note of the coach. */
  coachDocument: 'coach_document',
  /** Monday morning: the strategy note of each account with the coach. */
  coachStrategy: 'coach_strategy',
  /** Every hour: the threads of the applications read for an answer (read-only, ADR 0025). */
  repliesCheck: 'replies_check',
} as const;

/** Write the letter and the mail of a dossier with Claude, then check every line (ADR 0021). */
export interface DossierWriteJob {
  userId: string;
  dossierId: string;
  /** French, Dutch or English (decision D3); French when absent. */
  language?: 'fr' | 'nl' | 'en';
}

/** Ask Claude Sonnet for search keywords (one run of keyword_proposal_run). */
export interface KeywordsProposeJob {
  userId: string;
  runId: string;
}

export interface PushTestJob {
  userId: string;
  requestId?: string;
}

/** Run one collection pass (one row of collection_pass). */
export interface CollectPassJob {
  userId: string;
  passId: string;
}

/** Run the deterministic filter again on every offer of an account (phase 3 plan, section 6). */
export interface OffersScreenJob {
  userId: string;
}

/** Score with Claude the kept offers of an account still without a current Claude score. */
export interface OffersAiScoreJob {
  userId: string;
}

/** Measure the scorings against the ratings (one row of scoring_benchmark). */
export interface ScoringBenchmarkJob {
  userId: string;
  benchmarkId: string;
}

export interface CoachReplyJob {
  userId: string;
  /** The coach's message to fill, queued with Mehdi's. */
  messageId: string;
}

export interface CoachDocumentJob {
  userId: string;
  documentId: string;
}

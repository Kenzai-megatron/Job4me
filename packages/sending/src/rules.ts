import type { ScoreMethod } from '@job4me/contracts';
import type { DocumentProblem } from './checks';
import type { RecipientChoice } from './recipient';
import type { SendWindow } from './window';

// The rules of a sending (ADR 0024), evaluated by this code alone: the AI never reaches them.
// Two kinds:
// - the guards hold for every mail, approved or automatic: stop, suspension, quota, mailbox,
//   recipient, exclusions, pieces;
// - the gates decide what may leave without Mehdi: score, confidence, employer already
//   contacted. A gate that does not pass sends the application to Mehdi's approval; when he
//   approves, it is shown to him, never silently skipped.

/** Mehdi's rules (send_rules), within the bounds of the configuration. */
export interface SendRules {
  /** Decision D4: false, each mail waits for Mehdi's approval. */
  automatic: boolean;
  /** Every mail goes to Mehdi's own address, subject marked (default). */
  testMode: boolean;
  minScore: number;
  window: SendWindow;
  cancelDelayMinutes: number;
  companyIntervalDays: number;
  excludedKeywords: readonly string[];
  attachDocx: boolean;
}

export type GuardName =
  | 'stopped'
  | 'suspended'
  | 'quota'
  | 'mailbox'
  | 'recipient'
  | 'excluded_company'
  | 'excluded_keyword'
  | 'pieces';
export type GateName = 'score' | 'confidence' | 'company_contacted' | 'recipient_doubt';

export interface Finding<Name extends string> {
  name: Name;
  /** A word, a number or a date the interface puts in the sentence. */
  detail?: string;
}

export interface SendContext {
  rules: SendRules;
  weeklyQuota: number;
  stopped: boolean;
  suspended: boolean;
  /** Real mails since Monday 00:00 in Brussels (test mails reach nobody else, not counted). */
  sentThisWeek: number;
  /** The linked mailbox, valid; always true outside production (Mailpit, simulated). */
  mailboxReady: boolean;
  recipient: RecipientChoice;
  pieces: readonly DocumentProblem[];
  /** The offer's employer is among the profile's excluded companies (the current one too). */
  excludedCompany: boolean;
  /** The offer's title and text, for the excluded keywords. */
  offerText: string;
  score: { value: number; method: ScoreMethod; confidence: 'low' | 'normal' } | null;
  /** When the same employer last received an application by mail, if ever. */
  companyContactedAt: Date | null;
  now: Date;
}

export interface Evaluation {
  /** Nothing may leave while one of them holds. */
  guards: Finding<GuardName>[];
  /** What keeps the mail from leaving without Mehdi: shown when he approves. */
  gates: Finding<GateName>[];
}

function normalized(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

export function evaluate(context: SendContext): Evaluation {
  const guards: Finding<GuardName>[] = [];
  const gates: Finding<GateName>[] = [];
  if (context.stopped) guards.push({ name: 'stopped' });
  if (context.suspended) guards.push({ name: 'suspended' });
  if (!context.rules.testMode && context.sentThisWeek >= context.weeklyQuota) {
    guards.push({ name: 'quota', detail: String(context.weeklyQuota) });
  }
  if (!context.mailboxReady) guards.push({ name: 'mailbox' });
  if (!context.recipient.address) guards.push({ name: 'recipient' });
  if (context.excludedCompany) guards.push({ name: 'excluded_company' });
  const text = normalized(context.offerText);
  const keyword = context.rules.excludedKeywords.find(
    (word) => word.trim() !== '' && text.includes(normalized(word.trim())),
  );
  if (keyword) guards.push({ name: 'excluded_keyword', detail: keyword });
  for (const problem of context.pieces) guards.push({ name: 'pieces', detail: problem });

  if (!context.score || context.score.value < context.rules.minScore) {
    gates.push({ name: 'score', detail: String(context.score?.value ?? '') });
  }
  if (!context.score || context.score.method === 'rules' || context.score.confidence !== 'normal') {
    gates.push({ name: 'confidence' });
  }
  const contacted = context.companyContactedAt;
  const interval = context.rules.companyIntervalDays * 86_400_000;
  if (contacted && context.now.getTime() - contacted.getTime() < interval) {
    gates.push({ name: 'company_contacted', detail: contacted.toISOString() });
  }
  if (context.recipient.address && context.recipient.reason !== 'company_domain') {
    gates.push({ name: 'recipient_doubt', detail: context.recipient.reason });
  }
  return { guards, gates };
}

/** Whether a mail may be scheduled: never with a guard; without Mehdi, only with no gate. */
export function maySchedule(evaluation: Evaluation, approvedByMehdi: boolean): boolean {
  return evaluation.guards.length === 0 && (approvedByMehdi || evaluation.gates.length === 0);
}

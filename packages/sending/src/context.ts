import { employerWords, excludedEmployer } from '@job4me/collect';
import type { Settings } from '@job4me/config';
import type { ApplicationSending } from '@job4me/contracts';
import { and, type ApplicationRow, eq, isNotNull, ne, schema, type Transaction } from '@job4me/db';
import { currentPlan, limitOf, weekStart } from '@job4me/plans';
import { checkPieces } from './checks';
import { loadPieces, type Pieces } from './pieces';
import {
  chooseRecipient,
  domainMatchesCompany,
  extractAddresses,
  type RecipientChoice,
} from './recipient';
import { evaluate, type Evaluation, type SendRules } from './rules';
import { mailsSentSince, rulesOf, type StoredRules } from './store';

// What the sending rules say of an application by mail (ADR 0024), from the data of its account
// only. The same evaluation runs on the application's page, when Mehdi approves, and when the
// queue sends.

/** The offer's postings: their text, where an address may be, and the employers they name. */
export async function offerTextOf(tx: Transaction, userId: string, offerId: string) {
  const postings = await tx
    .select({
      title: schema.jobOffers.title,
      company: schema.jobOffers.company,
      description: schema.jobOffers.description,
      details: schema.jobOffers.details,
    })
    .from(schema.jobOffers)
    .where(and(eq(schema.jobOffers.userId, userId), eq(schema.jobOffers.offerId, offerId)));
  return {
    text: postings
      .map((posting) => [posting.title, posting.description, posting.details ?? ''].join('\n'))
      .join('\n'),
    companies: postings.map((posting) => posting.company),
  };
}

/** The recipient of an offer: by code, from its text, never by the AI. */
export async function recipientOf(
  tx: Transaction,
  settings: Settings,
  userId: string,
  offerId: string | null,
  company: string | null,
): Promise<RecipientChoice> {
  if (!offerId) return { address: null, reason: 'none', candidates: [] };
  const { text } = await offerTextOf(tx, userId, offerId);
  return chooseRecipient(text, company, settings.sending.freeMailDomains);
}

/** Why the stored address was retained, against the employer and the free mailboxes. */
function storedRecipient(
  address: string | null,
  company: string | null,
  candidates: string[],
  freeMailDomains: readonly string[],
): RecipientChoice {
  if (!address) return { address: null, reason: 'none', candidates };
  const domain = address.split('@')[1] ?? '';
  const reason =
    company && domainMatchesCompany(domain, company)
      ? 'company_domain'
      : freeMailDomains.includes(domain)
        ? 'free_mail'
        : 'other_domain';
  return { address, reason, candidates };
}

/** When the same employer last received a mail from Mehdi, apart from this application. */
async function companyContactedAt(tx: Transaction, userId: string, row: ApplicationRow) {
  const name = employerWords(row.offerCompany ?? '').join(' ');
  if (!name) return null;
  const sent = await tx
    .select({ company: schema.applications.offerCompany, sentAt: schema.applications.sentAt })
    .from(schema.applications)
    .where(
      and(
        eq(schema.applications.userId, userId),
        eq(schema.applications.channel, 'mail'),
        isNotNull(schema.applications.sentAt),
        eq(schema.applications.sentInTestMode, false),
        ne(schema.applications.id, row.id),
      ),
    );
  const times = sent
    .filter((other) => employerWords(other.company ?? '').join(' ') === name)
    .map((other) => other.sentAt?.getTime() ?? 0);
  return times.length > 0 ? new Date(Math.max(...times)) : null;
}

export function windowRules(rules: StoredRules): SendRules {
  return {
    ...rules,
    window: {
      days: rules.windowDays,
      startHour: rules.windowStartHour,
      endHour: rules.windowEndHour,
    },
  };
}

export interface ApplicationEvaluation {
  sending: ApplicationSending;
  evaluation: Evaluation;
  rules: StoredRules;
  pieces: Pieces | null;
}

/**
 * Everything the rules weigh for one application by mail. `mailboxReady` comes from the
 * caller, who knows the transport: always true outside production.
 */
export async function evaluateApplication(
  tx: Transaction,
  input: {
    userId: string;
    row: ApplicationRow;
    settings: Settings;
    now: Date;
    mailboxReady: boolean;
  },
): Promise<ApplicationEvaluation> {
  const { userId, row, settings, now } = input;
  const rules = await rulesOf(tx, userId, settings);
  const offer = row.offerId ? await offerTextOf(tx, userId, row.offerId) : null;
  const recipient = storedRecipient(
    row.recipient,
    row.offerCompany,
    offer ? extractAddresses(offer.text) : [],
    settings.sending.freeMailDomains,
  );
  const pieces = row.dossierId ? await loadPieces(tx, userId, row.dossierId) : null;
  const problems = pieces
    ? checkPieces({
        status: pieces.status,
        language: pieces.language,
        offerTitle: row.offerTitle,
        offerCompany: row.offerCompany,
        cv: pieces.cv.content,
        letter: pieces.letter.content,
        mail: pieces.mail.content,
      })
    : (['not_ready'] as const);

  const [score] = row.offerId
    ? await tx
        .select({
          value: schema.offerScores.score,
          method: schema.offerScores.method,
          confidence: schema.offerScores.confidence,
        })
        .from(schema.offerScores)
        .where(
          and(eq(schema.offerScores.userId, userId), eq(schema.offerScores.offerId, row.offerId)),
        )
    : [];
  const excludedNames = await tx
    .select({ name: schema.excludedCompanies.name })
    .from(schema.excludedCompanies)
    .where(eq(schema.excludedCompanies.userId, userId));

  const evaluation = evaluate({
    rules: windowRules(rules),
    // The plan's quota (ADR 0026): what the week already used stays counted after a change.
    weeklyQuota: limitOf(await currentPlan(tx, settings, userId), 'mail'),
    stopped: rules.stoppedAt !== null,
    suspended: rules.suspendedAt !== null,
    sentThisWeek: await mailsSentSince(tx, userId, weekStart(now, settings.plans.timeZone)),
    mailboxReady: input.mailboxReady,
    recipient,
    pieces: problems,
    excludedCompany: excludedEmployer(
      [row.offerCompany ?? '', ...(offer?.companies ?? [])],
      excludedNames.map((company) => company.name),
    ),
    offerText: [row.offerTitle, offer?.text ?? ''].join('\n'),
    score: score
      ? {
          value: score.value,
          method: score.method as 'rules' | 'claude_quick' | 'claude_detailed',
          confidence: score.confidence as 'low' | 'normal',
        }
      : null,
    companyContactedAt: await companyContactedAt(tx, userId, row),
    now,
  });
  return {
    sending: {
      recipient,
      guards: evaluation.guards,
      gates: evaluation.gates,
      automatic: rules.automatic,
      testMode: rules.testMode,
    },
    evaluation,
    rules,
    pieces,
  };
}

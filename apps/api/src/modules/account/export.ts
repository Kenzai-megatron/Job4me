import { type Identity, identitySchema } from '@job4me/contracts';
import { asc, eq, getTableColumns, schema, type Transaction } from '@job4me/db';
import { aadFor, decrypt } from '@job4me/security';
import type { AppDeps } from '../../context';

// The export of an account's data (phase 7 plan, section 6; ADR 0029). An allowlist of tables and
// columns: a new column is never exported by accident, and a test fails while a table of the
// account is neither exported nor excluded with its reason. Read in one transaction under
// row-level security for the account: nothing of another account can be in it. Never a secret.

/** One table of the export: the columns written, and those left out on purpose. */
export interface ExportPart {
  table: Parameters<typeof getTableColumns>[0] & { userId: unknown; createdAt?: unknown };
  /** Property names of the table, in the order written. */
  columns: readonly string[];
  /** Every other column of the table, left out on purpose (secrets, technical fields). */
  omitted: readonly string[];
  /** One row per account (the profile, the sending rules, the plan): an object, not a list. */
  single?: boolean;
}

const stamps = ['createdAt', 'updatedAt'] as const;

/** The parts of the export, by the name they take in the file. */
export const EXPORTED: Record<string, ExportPart> = {
  profile: {
    table: schema.profiles,
    single: true,
    columns: [
      'motivations',
      'motivationTags',
      'baseCity',
      'basePostalCode',
      'radiusKm',
      'contractTypes',
      'workRegimes',
      'remotePreference',
      'salaryMinMonthly',
      'availableFrom',
      'scoringInstructions',
      'scoringWeights',
      ...stamps,
    ],
    omitted: ['id', 'userId'],
  },
  targetJobs: {
    table: schema.targetJobs,
    columns: ['id', 'title', 'position', ...stamps],
    omitted: ['userId'],
  },
  keywords: {
    table: schema.searchKeywords,
    columns: ['id', 'keyword', 'language', 'priority', 'origin', 'status', ...stamps],
    omitted: ['userId'],
  },
  sectors: {
    table: schema.sectorPreferences,
    columns: ['id', 'sector', 'kind', ...stamps],
    omitted: ['userId'],
  },
  skills: {
    table: schema.skills,
    columns: ['id', 'name', 'level', 'years', ...stamps],
    omitted: ['userId'],
  },
  languages: {
    table: schema.languageLevels,
    columns: ['id', 'language', 'overall', 'understanding', 'speaking', 'writing', ...stamps],
    omitted: ['userId'],
  },
  experiences: {
    table: schema.experiences,
    columns: [
      'id',
      'title',
      'employer',
      'location',
      'startMonth',
      'endMonth',
      'current',
      'description',
      ...stamps,
    ],
    omitted: ['userId'],
  },
  facts: {
    table: schema.facts,
    columns: ['id', 'experienceId', 'text', 'origin', ...stamps],
    omitted: ['userId'],
  },
  educations: {
    table: schema.educations,
    columns: ['id', 'degree', 'institution', 'year', ...stamps],
    omitted: ['userId'],
  },
  certifications: {
    table: schema.certifications,
    columns: ['id', 'name', 'issuer', 'year', ...stamps],
    omitted: ['userId'],
  },
  eliminationRules: {
    table: schema.eliminationRules,
    columns: ['id', 'kind', 'value', ...stamps],
    omitted: ['userId'],
  },
  titleFilter: {
    table: schema.titleFilterRules,
    columns: ['id', 'list', 'expression', ...stamps],
    omitted: ['userId'],
  },
  excludedCompanies: {
    table: schema.excludedCompanies,
    columns: ['id', 'name', 'reason', ...stamps],
    omitted: ['userId'],
  },
  savedOffers: {
    table: schema.savedOffers,
    columns: ['id', 'title', 'company', 'url', 'savedOn', 'source', ...stamps],
    omitted: ['userId'],
  },
  pastApplications: {
    table: schema.pastApplications,
    columns: ['id', 'title', 'company', 'url', 'appliedOn', 'source', ...stamps],
    omitted: ['userId'],
  },
  offerRatings: {
    table: schema.offerRatings,
    columns: ['id', 'offerId', 'rating', 'note', ...stamps],
    omitted: ['userId'],
  },
  applications: {
    table: schema.applications,
    columns: [
      'id',
      'offerId',
      'dossierId',
      'offerTitle',
      'offerCompany',
      'channel',
      'status',
      'applyUrl',
      'recipient',
      'scheduledAt',
      'approvedAt',
      'heldAt',
      'heldReasons',
      'sendingAt',
      'sentAt',
      'sentTo',
      'sentInTestMode',
      'sentVersions',
      'followUpStatus',
      'followUpProposedAt',
      'followUpScheduledAt',
      'followUpSendingAt',
      'followedUpAt',
      'followUpTo',
      'followUpBody',
      'replyDetectedAt',
      ...stamps,
    ],
    // Gmail's own identifiers of the messages: technical, and useless outside this mailbox link.
    omitted: ['userId', 'gmailMessageId', 'gmailThreadId', 'messageIdHeader', 'followUpMessageId'],
  },
  applicationEvents: {
    table: schema.applicationEvents,
    columns: ['id', 'applicationId', 'fromStatus', 'toStatus', 'actor', 'note', 'createdAt'],
    omitted: ['userId', 'updatedAt'],
  },
  masterCvs: {
    table: schema.masterCvs,
    columns: ['id', 'targetJobId', 'template', 'language', 'layout', ...stamps],
    omitted: ['userId'],
  },
  dossiers: {
    table: schema.dossiers,
    columns: [
      'id',
      'offerId',
      'offerTitle',
      'offerCompany',
      'offerLanguage',
      'masterCvId',
      'language',
      'status',
      'relevance',
      'writingStatus',
      ...stamps,
    ],
    omitted: ['userId', 'writingError', 'writingAt'],
  },
  documents: {
    table: schema.documents,
    columns: ['id', 'kind', 'masterCvId', 'dossierId', 'currentVersion', ...stamps],
    omitted: ['userId'],
  },
  documentVersions: {
    table: schema.documentVersions,
    columns: ['id', 'documentId', 'number', 'origin', 'content', 'createdAt'],
    omitted: ['userId', 'updatedAt'],
  },
  coachMessages: {
    table: schema.coachMessages,
    columns: ['id', 'author', 'text', 'actions', 'status', 'createdAt'],
    omitted: ['userId', 'updatedAt', 'errorCode'],
  },
  coachDocuments: {
    table: schema.coachDocuments,
    columns: ['id', 'kind', 'applicationId', 'status', 'content', ...stamps],
    omitted: ['userId', 'errorCode'],
  },
  sendRules: {
    table: schema.sendRules,
    single: true,
    columns: [
      'automatic',
      'testMode',
      'minScore',
      'windowDays',
      'windowStartHour',
      'windowEndHour',
      'cancelDelayMinutes',
      'companyIntervalDays',
      'excludedKeywords',
      'attachDocx',
      'stoppedAt',
      'suspendedAt',
      'updatedAt',
    ],
    omitted: ['id', 'userId', 'createdAt'],
  },
  subscription: {
    table: schema.subscriptions,
    single: true,
    columns: ['plan', 'since'],
    omitted: ['id', 'userId', 'createdAt', 'updatedAt'],
  },
  subscriptionEvents: {
    table: schema.subscriptionEvents,
    columns: ['fromPlan', 'toPlan', 'priceCents', 'simulated', 'createdAt'],
    omitted: ['id', 'userId', 'updatedAt'],
  },
  sources: {
    table: schema.sourceSettings,
    columns: ['source', 'enabled', 'updatedAt'],
    // The waits, quotas and alerts of the collection: technical, and found again by it.
    omitted: [
      'id',
      'userId',
      'createdAt',
      'cooldownUntil',
      'quotaRemaining',
      'quotaCheckedAt',
      'alert',
      'alertSince',
      'alertRead',
      'alertUsual',
      'alertNotifiedAt',
    ],
  },
  employerPages: {
    table: schema.employerPages,
    columns: ['ats', 'name', 'board', 'instance', 'site', 'enabled', 'createdAt'],
    omitted: ['id', 'userId', 'updatedAt', 'status', 'readCount', 'foundCount', 'checkedAt'],
  },
};

/**
 * The tables of an account left out of the export, with their reason. The account itself and the
 * identity are written apart (the identity is decrypted for the file).
 */
export const EXCLUDED: Record<string, string> = {
  user: 'written apart: address, name, language and time zone only, never the password',
  profile_identity: 'written apart, decrypted',
  passkey: 'sign-in key',
  session: 'session token (secret)',
  auth_challenge: 'sign-in challenge',
  auth_throttle: 'sign-in attempts counter',
  one_time_token: 'one-time token (secret)',
  totp_secret: 'TOTP secret',
  recovery_code: 'recovery codes (secret)',
  push_subscription: "a device's notification address (gives access to the device)",
  mail_account: 'Gmail token (secret)',
  upload: 'an uploaded file: what was validated from it is in the profile',
  import_run: 'technical processing of an import',
  import_proposal: 'import proposals, already applied or set aside',
  keyword_proposal_run: "the AI's keyword proposals",
  ai_call: 'technical log of the AI calls, without content',
  ai_budget_hold: 'technical spending reservation',
  quota_usage: 'technical quota counter',
  scoring_benchmark: 'technical measure of the scoring',
  collection_pass: 'technical log of the collection',
  source_run: 'technical log of the collection',
  offer: 'collected offers: third-party data the collection finds again',
  job_offer: 'collected offers: third-party data the collection finds again',
  offer_score: 'scores of the collected offers, computed again',
};

/** The rows of one part, its columns only, oldest first. */
async function rowsOf(tx: Transaction, userId: string, part: ExportPart) {
  // Every part is a table of the account (common columns): typed as one of them to be queried.
  const table = part.table as typeof schema.targetJobs;
  const all = getTableColumns(table) as unknown as Record<string, typeof table.id>;
  const selection = Object.fromEntries(part.columns.map((name) => [name, all[name]!]));
  const query = tx.select(selection).from(table).where(eq(table.userId, userId));
  return 'createdAt' in all ? query.orderBy(asc(table.createdAt)) : query;
}

/** The account's data as one JSON document, version 1 of the format. */
export async function exportAccount(
  tx: Transaction,
  deps: Pick<AppDeps, 'keys'>,
  userId: string,
  now: Date,
): Promise<Record<string, unknown>> {
  const [account] = await tx
    .select({
      email: schema.users.email,
      displayName: schema.users.displayName,
      locale: schema.users.locale,
      timeZone: schema.users.timeZone,
      createdAt: schema.users.createdAt,
    })
    .from(schema.users)
    .where(eq(schema.users.id, userId));
  const [identityRow] = await tx
    .select({ ciphertext: schema.profileIdentities.ciphertext })
    .from(schema.profileIdentities)
    .where(eq(schema.profileIdentities.userId, userId));
  let identity: Identity | null = null;
  if (identityRow) {
    const plain = decrypt(
      deps.keys.identity,
      identityRow.ciphertext,
      aadFor('profile_identity', 'ciphertext', userId),
    );
    identity = identitySchema.parse(JSON.parse(plain.toString('utf8')));
  }
  const parts: Record<string, unknown> = {};
  for (const [name, part] of Object.entries(EXPORTED)) {
    const rows = await rowsOf(tx, userId, part);
    parts[name] = part.single ? (rows[0] ?? null) : rows;
  }
  return {
    format: 'job4me-export',
    version: 1,
    exportedAt: now.toISOString(),
    account: account ?? null,
    identity,
    ...parts,
  };
}

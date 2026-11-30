import type { Settings } from '@job4me/config';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  loadCvProfile,
  loadPractical,
  schema,
  type Transaction,
} from '@job4me/db';
import { formatDate, resources } from '@job4me/i18n';
import { currentPlan, limitOf, unitsUsed, weekStart } from '@job4me/plans';
import { mailsSentSince, weeklySummary } from '@job4me/sending';
import { cut, neutral } from '../ai/scoring';
import { writingFacts } from '../ai/writing';

// The coach's reading file (ADR 0027, decision D2): all the coach may know, prepared by the code
// for each request. The profile without identity or contact details, the applications without
// any recruiter's address or name, the best offers of the last weeks, the numbers of the week.
// Every object carries an alias (t1, a2, o3); the model gets no tool and can read nothing else.

const DAY_MS = 86_400_000;

export interface ReadingFile {
  /** The data sent to Claude, each part between its tags. */
  text: string;
  /** The aliases the coach may name in an action, and what they stand for. */
  offers: ReadonlyMap<string, { id: string; title: string }>;
  applications: ReadonlyMap<string, { id: string; title: string; status: string; channel: string }>;
}

const labels = resources.fr.translation.applications;
const statusOf = (status: string) => (labels.statuses as Record<string, string>)[status] ?? status;
const channelOf = (channel: string) =>
  (labels.channels as Record<string, string>)[channel] ?? channel;

/** One line of data: tags in it cannot close a block, and it stays short. */
const line = (text: string, chars = 400) => neutral(cut(text, chars));

export async function readingFileOf(
  tx: Transaction,
  settings: Settings,
  userId: string,
  now: Date,
): Promise<ReadingFile> {
  const limits = settings.ai.coach;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Brussels' }).format(now);

  // 1. The profile: the target jobs, then the facts the documents use, never the identity.
  const targetJobs = await tx
    .select({ id: schema.targetJobs.id, title: schema.targetJobs.title })
    .from(schema.targetJobs)
    .where(eq(schema.targetJobs.userId, userId))
    .orderBy(asc(schema.targetJobs.position));
  const profileLines = targetJobs.map(
    (job, index) => `t${index + 1} : Métier visé : ${line(job.title)}`,
  );
  const profile = targetJobs[0] ? await loadCvProfile(tx, userId, targetJobs[0].id) : null;
  if (profile) {
    const facts = writingFacts({
      profile,
      practical: await loadPractical(tx, userId),
      hidden: new Set(),
      offer: { title: '', company: null, location: null, text: null },
      today,
    }).filter((fact) => fact.source.kind !== 'target_job' && fact.source.kind !== 'offer');
    for (const fact of facts) profileLines.push(`${fact.id} : ${line(fact.text, 600)}`);
  }

  // 2. The latest applications: never the recruiter's address nor name.
  const applications = await tx
    .select({
      id: schema.applications.id,
      offerId: schema.applications.offerId,
      title: schema.applications.offerTitle,
      company: schema.applications.offerCompany,
      status: schema.applications.status,
      channel: schema.applications.channel,
      createdAt: schema.applications.createdAt,
      sentAt: schema.applications.sentAt,
      followedUpAt: schema.applications.followedUpAt,
      followUpStatus: schema.applications.followUpStatus,
      replyDetectedAt: schema.applications.replyDetectedAt,
    })
    .from(schema.applications)
    .where(eq(schema.applications.userId, userId))
    .orderBy(desc(schema.applications.updatedAt), desc(schema.applications.id))
    .limit(limits.applications);
  const offerIds = [...new Set(applications.flatMap((row) => (row.offerId ? [row.offerId] : [])))];
  const appliedScores =
    offerIds.length > 0
      ? await tx
          .select({ offerId: schema.offerScores.offerId, score: schema.offerScores.score })
          .from(schema.offerScores)
          .where(
            and(
              eq(schema.offerScores.userId, userId),
              inArray(schema.offerScores.offerId, offerIds),
            ),
          )
      : [];
  const scoreOf = new Map(appliedScores.map((row) => [row.offerId, row.score]));
  const applicationAliases = new Map<
    string,
    { id: string; title: string; status: string; channel: string }
  >();
  const applicationLines = applications.map((row, index) => {
    const alias = `a${index + 1}`;
    applicationAliases.set(alias, {
      id: row.id,
      title: row.title,
      status: row.status,
      channel: row.channel,
    });
    const score = row.offerId ? scoreOf.get(row.offerId) : undefined;
    return [
      `${alias} : ${line(row.title, 200)}${row.company ? ` chez ${line(row.company, 120)}` : ''}`,
      `statut : ${statusOf(row.status)}`,
      channelOf(row.channel),
      `créée le ${formatDate(row.createdAt)}`,
      row.sentAt ? `envoyée le ${formatDate(row.sentAt)}` : null,
      row.followedUpAt ? `relancée le ${formatDate(row.followedUpAt)}` : null,
      row.followUpStatus && !row.followedUpAt ? `relance : ${row.followUpStatus}` : null,
      row.replyDetectedAt ? `réponse repérée le ${formatDate(row.replyDetectedAt)}` : null,
      score !== undefined ? `score ${score}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
  });

  // 3. The best offers of the last weeks, kept by the filter, with their score and its reason.
  const since = new Date(now.getTime() - limits.offerWeeks * 7 * DAY_MS);
  const offers = await tx
    .select({
      id: schema.offers.id,
      retainedId: schema.offers.retainedId,
      placeName: schema.offers.placeName,
      distanceKm: schema.offers.distanceKm,
      remote: schema.offers.remote,
      proposedAt: schema.offers.alertedAt,
      score: schema.offerScores.score,
      method: schema.offerScores.method,
      reason: schema.offerScores.reason,
    })
    .from(schema.offers)
    .innerJoin(schema.offerScores, eq(schema.offerScores.offerId, schema.offers.id))
    .where(
      and(
        eq(schema.offers.userId, userId),
        isNull(schema.offers.excludedReason),
        gte(schema.offers.firstSeenAt, since),
      ),
    )
    .orderBy(desc(schema.offerScores.score), desc(schema.offers.firstSeenAt))
    .limit(limits.offers);
  const retained = offers.flatMap((row) => (row.retainedId ? [row.retainedId] : []));
  const postings =
    retained.length > 0
      ? await tx
          .select({
            id: schema.jobOffers.id,
            title: schema.jobOffers.title,
            company: schema.jobOffers.company,
          })
          .from(schema.jobOffers)
          .where(and(eq(schema.jobOffers.userId, userId), inArray(schema.jobOffers.id, retained)))
      : [];
  const postingOf = new Map(postings.map((row) => [row.id, row]));
  const withDossier = new Set(
    offers.length > 0
      ? (
          await tx
            .select({ offerId: schema.dossiers.offerId })
            .from(schema.dossiers)
            .where(
              and(
                eq(schema.dossiers.userId, userId),
                inArray(
                  schema.dossiers.offerId,
                  offers.map((row) => row.id),
                ),
              ),
            )
        ).map((row) => row.offerId)
      : [],
  );
  const offerAliases = new Map<string, { id: string; title: string }>();
  const offerLines = offers.flatMap((row) => {
    const posting = row.retainedId ? postingOf.get(row.retainedId) : undefined;
    if (!posting) return [];
    const alias = `o${offerAliases.size + 1}`;
    offerAliases.set(alias, { id: row.id, title: posting.title });
    const place = [
      row.placeName,
      row.distanceKm !== null ? `${row.distanceKm} km` : null,
      row.remote === 'full' ? 'télétravail' : row.remote === 'hybrid' ? 'hybride' : null,
    ]
      .filter(Boolean)
      .join(', ');
    return [
      [
        `${alias} : ${line(posting.title, 200)} chez ${line(posting.company, 120)}`,
        place ? line(place, 120) : null,
        `score ${row.score}${row.method === 'rules' ? ' (sans IA)' : ''}`,
        row.proposedAt ? 'proposée' : null,
        withDossier.has(row.id) ? 'dossier préparé' : null,
        row.reason ? `raison : ${line(row.reason, 300)}` : null,
      ]
        .filter(Boolean)
        .join(' · '),
    ];
  });

  // 4. The numbers of the week, and what the plan still allows.
  const summary = await weeklySummary(tx, userId, settings, now);
  const plan = await currentPlan(tx, settings, userId);
  const start = weekStart(now, settings.plans.timeZone);
  const week = [
    `Semaine depuis le lundi ${formatDate(start)}, formule ${plan.name === 'premium' ? 'Premium' : 'Basic'}.`,
    `Nouvelles offres à 80 ou plus : ${summary.week.topOffers} ; candidatures envoyées : ${summary.week.sent} ; réponses : ${summary.week.replies} ; entretiens : ${summary.week.interviews}.`,
    `À faire : ${Object.entries(summary.toDo)
      .map(([key, count]) => `${key} ${count}`)
      .join(', ')}.`,
    `Quotas : dossiers ${await unitsUsed(tx, settings, userId, 'dossier', now)} sur ${limitOf(plan, 'dossier')}, envois ${await mailsSentSince(tx, userId, start)} sur ${limitOf(plan, 'mail')}, offres proposées ${await unitsUsed(tx, settings, userId, 'proposed_offer', now)} sur ${limitOf(plan, 'proposed_offer')}.`,
  ];

  const text = [
    '<profil>',
    ...(profileLines.length > 0 ? profileLines : ['(profil vide)']),
    '</profil>',
    '',
    '<candidatures>',
    ...(applicationLines.length > 0 ? applicationLines : ['(aucune candidature)']),
    '</candidatures>',
    '',
    '<offres>',
    ...(offerLines.length > 0 ? offerLines : ['(aucune offre notée ces dernières semaines)']),
    '</offres>',
    '',
    '<semaine>',
    ...week,
    '</semaine>',
  ].join('\n');
  return { text, offers: offerAliases, applications: applicationAliases };
}

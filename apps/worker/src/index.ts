import { assertSourceSettings, availableConnectors, Gazetteer } from '@job4me/collect';
import { loadConfig, loadSecrets } from '@job4me/config';
import {
  type CoachDocumentJob,
  type CoachReplyJob,
  type CollectPassJob,
  type KeywordsProposeJob,
  type DossierWriteJob,
  type OffersAiScoreJob,
  type OffersScreenJob,
  type PushTestJob,
  QUEUES,
  type ScoringBenchmarkJob,
} from '@job4me/contracts';
import { connect, queueOptions, readLocalities, withUser } from '@job4me/db';
import { createLogger } from '@job4me/logger';
import { googleFor, parseGoogleClient, readerFor, transportFor } from '@job4me/mail';
import { deriveKey, parseKey, parseMasterKey } from '@job4me/security';
import { PgBoss } from 'pg-boss';
import { createAiService } from './ai/service';
import { replyToCoach } from './coach/chat';
import { writeCoachDocument } from './coach/documents';
import { writeStrategyNotes } from './coach/strategy';
import { runBenchmark } from './collect/benchmark';
import { scoreWithClaude } from './collect/claude';
import { runPass } from './collect/pass';
import { prepareStoredPostings } from './collect/postings';
import { screenOffers, screenProfileOf } from './collect/screen';
import { scoreOffers, scoringContextOf } from './collect/scoring';
import { purgeCollection, schedulePasses } from './collect/schedule';
import { proposeForEveryone, proposeOffers } from './collect/top-offers';
import { writeDossier } from './jobs/dossier-write';
import { type SendDeps } from './jobs/send';
import { sendingTick } from './jobs/sending-tick';
import { sendWeeklySummaries } from './jobs/weekly-summary';
import { checkReplies } from './jobs/replies';
import { alertsMailbox } from './collect/mailbox';
import { proposeKeywords } from './jobs/keywords';
import { purgeCoach, purgeExpired, purgeImports, purgeRecruiters } from './jobs/purge';
import { sendTestNotification } from './jobs/push-test';
import { type PushMessage, pushToUser } from './notify';
import { startStructurer } from './jobs/structurer';

// The worker runs background jobs from the PostgreSQL queue (SPEC section 10).

async function ensureQueue(
  boss: PgBoss,
  name: string,
  options?: { expireInSeconds: number; retryLimit: number },
) {
  if (!(await boss.getQueue(name))) await boss.createQueue(name, options);
  else if (options) await boss.updateQueue(name, options);
}

async function main(): Promise<void> {
  const config = loadConfig();
  const secrets = loadSecrets();
  const logger = createLogger({ name: 'worker' });
  const database = connect(secrets.databaseUrl, { applicationName: 'job4me-worker', max: 5 });
  const boss = new PgBoss({ ...queueOptions(secrets.databaseUrl), max: 4 });
  boss.on('error', (error) => logger.error({ err: error }, 'queue error'));
  await boss.start();

  await ensureQueue(boss, QUEUES.pushTest);
  await ensureQueue(boss, QUEUES.maintenancePurge);
  await ensureQueue(boss, QUEUES.keywordsPropose);
  await boss.schedule(QUEUES.maintenancePurge, config.settings.worker.purgeCron, null, {
    tz: 'Europe/Brussels',
  });

  const vapid =
    secrets.vapidPublicKey && secrets.vapidPrivateKey
      ? {
          subject: config.settings.push.vapidSubject,
          publicKey: secrets.vapidPublicKey,
          privateKey: secrets.vapidPrivateKey,
        }
      : null;

  // Claude API (ADR 0009): without a key, every AI step answers "not configured".
  const ai = createAiService({
    db: database.db,
    settings: config.settings,
    logger,
    apiKey: secrets.anthropicApiKey,
  });
  logger.info({ enabled: ai.enabled }, 'claude api');

  // Collection (ADR 0013): a pass is never retried by the queue (a private person's pace), and
  // may run as long as its budget before the queue considers it lost.
  assertSourceSettings(config.settings);
  const connectors = availableConnectors(config.settings);
  const { collect } = config.settings;
  await ensureQueue(boss, QUEUES.collectSchedule);
  await ensureQueue(boss, QUEUES.collectPass, {
    expireInSeconds: Math.ceil(collect.staleAfterMs / 1000),
    retryLimit: 0,
  });
  await boss.schedule(QUEUES.collectSchedule, collect.schedule.cron, null, {
    tz: collect.schedule.timeZone,
  });
  // The Belgian localities (ADR 0017), loaded by the migration: read once.
  const gazetteer = new Gazetteer(await readLocalities(database.db), config.settings.geo);
  // Postings stored before their identity (ADR 0016) or their place (ADR 0017) existed get
  // them, before any pass may add to their announcements.
  await prepareStoredPostings(
    { db: database.db, logger, gazetteer, settings: config.settings },
    connectors.map((connector) => connector.name),
  );
  // Push to the phone (decision D4: silent sources; D7: new offers of 80 or more).
  const notify = vapid
    ? (userId: string, message: PushMessage) =>
        pushToUser({ db: database.db, logger, vapid }, userId, message)
    : undefined;
  const scoringDeps = { db: database.db, ai, settings: config.settings, logger };
  const proposalDeps = { ...scoringDeps, ...(notify ? { notify } : {}) };
  const topOffers = (userId: string) => proposeOffers(proposalDeps, userId);
  // The scoring by Claude after each pass (phase 3 plan, sections 7 bis and 8), when the setting
  // switches it on (decision D5: off); one run per account at a time, never run twice. The new
  // offers of 80 or more are told once it is done (decision D7).
  const claudeScoring = config.settings.ai.scoring.enabled;
  await ensureQueue(boss, QUEUES.offersAiScore, {
    expireInSeconds: Math.ceil(config.settings.ai.scoring.staleAfterMs / 1000),
    retryLimit: 0,
  });
  await boss.work<OffersAiScoreJob>(QUEUES.offersAiScore, async (jobs) => {
    for (const job of jobs) {
      await scoreWithClaude(scoringDeps, job.data.userId);
      await topOffers(job.data.userId);
    }
  });
  // The letter and the mail of a dossier written by Claude, then checked (ADR 0022 and 0021):
  // asked for by Mehdi, never run twice by the queue (a call is paid for once).
  await ensureQueue(boss, QUEUES.dossierWrite, {
    expireInSeconds: Math.ceil(config.settings.ai.documents.writing.staleAfterMs / 1000),
    retryLimit: 0,
  });
  await boss.work<DossierWriteJob>(QUEUES.dossierWrite, async (jobs) => {
    for (const job of jobs) await writeDossier(scoringDeps, job.data);
  });
  // The measure of the reference set (phase 3 plan, section 9), asked for from the home machine.
  await ensureQueue(boss, QUEUES.scoringBenchmark, {
    expireInSeconds: Math.ceil(config.settings.scoring.reference.timeoutMs / 1000),
    retryLimit: 0,
  });
  await boss.work<ScoringBenchmarkJob>(QUEUES.scoringBenchmark, async (jobs) => {
    for (const job of jobs) await runBenchmark(scoringDeps, job.data);
  });
  // The sending queue (ADR 0024): every minute, each account's due mails leave one at a time,
  // every rule checked again; never retried by the queue. The environment picks the transport:
  // Gmail in production only (ADR 0023).
  const master = parseMasterKey(secrets.masterKey);
  const sendDeps: SendDeps = {
    db: database.db,
    config,
    logger,
    keys: { mailToken: deriveKey(master, 'mail-token'), identity: deriveKey(master, 'identity') },
    mail: {
      transport: transportFor(config.env, {
        host: config.settings.mail.smtpHost,
        port: config.settings.mail.smtpPort,
      }),
      google: googleFor(config.env),
      client: parseGoogleClient(secrets.googleOAuthClient),
    },
    ...(notify ? { notify } : {}),
  };
  // Read-only access to the mailbox (decision D3): the alerts of the alias and the answers.
  const reader = readerFor(config.env);
  const collectDeps = {
    db: database.db,
    gazetteer,
    settings: config.settings,
    logger,
    connectors,
    // Adzuna and SerpApi (decision D2): empty until Mehdi writes them on the home machine.
    secrets: secrets.sourceKeys,
    // Silent sources reach the phone (decision D4) when the push keys exist.
    ...(notify ? { notify } : {}),
    // After a pass: the scoring by Claude when it is on, else at once the new offers of 80.
    afterPass: (userId: string) =>
      claudeScoring
        ? boss.send(QUEUES.offersAiScore, { userId }, { singletonKey: userId })
        : topOffers(userId),
    // The alerts of the alias (ADR 0025), once Mehdi grants the read-only scope.
    mailboxFor: alertsMailbox({
      db: database.db,
      settings: config.settings,
      keys: sendDeps.keys,
      mail: { google: sendDeps.mail.google, client: sendDeps.mail.client, reader },
    }),
  };
  await boss.work(QUEUES.collectSchedule, async () => {
    await schedulePasses({
      ...collectDeps,
      queue: { send: (name, data) => boss.send(name, data) },
    });
  });
  // The threads of the applications, every hour: « réponse reçue » proposed, never set.
  await ensureQueue(boss, QUEUES.repliesCheck, { expireInSeconds: 1800, retryLimit: 0 });
  await boss.schedule(QUEUES.repliesCheck, config.settings.sending.repliesCron, null, {
    tz: 'Europe/Brussels',
  });
  await boss.work(QUEUES.repliesCheck, async () => {
    await checkReplies({ ...sendDeps, reader });
  });
  await ensureQueue(boss, QUEUES.sendingTick, { expireInSeconds: 600, retryLimit: 0 });
  await boss.schedule(QUEUES.sendingTick, config.settings.sending.tickCron, null, {
    tz: 'Europe/Brussels',
  });
  await boss.work(QUEUES.sendingTick, async () => {
    await sendingTick(sendDeps);
  });
  // Monday at 00:00 the quotas start again: the offers of 80 or more that waited are proposed
  // within the new week's quota (ADR 0026).
  await ensureQueue(boss, QUEUES.offersPropose, { expireInSeconds: 600, retryLimit: 0 });
  await boss.schedule(QUEUES.offersPropose, config.settings.plans.proposalCron, null, {
    tz: config.settings.plans.timeZone,
  });
  await boss.work(QUEUES.offersPropose, async () => {
    await proposeForEveryone(proposalDeps);
  });
  // Every Monday morning, the numbers of the week that ended (ADR 0025).
  await ensureQueue(boss, QUEUES.summaryWeekly, { expireInSeconds: 600, retryLimit: 0 });
  await boss.schedule(QUEUES.summaryWeekly, config.settings.sending.weeklySummaryCron, null, {
    tz: 'Europe/Brussels',
  });
  await boss.work(QUEUES.summaryWeekly, async () => {
    await sendWeeklySummaries(sendDeps);
  });
  // One pass at a time (localConcurrency 1): never two calls to the same site at once.
  await boss.work<CollectPassJob>(QUEUES.collectPass, async (jobs) => {
    for (const job of jobs) await runPass(collectDeps, job.data);
  });
  // The deterministic filter, then the scoring, again on every offer of an account whose
  // profile changed (phase 3 plan, sections 6 and 7).
  await ensureQueue(boss, QUEUES.offersScreen);
  await boss.work<OffersScreenJob>(QUEUES.offersScreen, async (jobs) => {
    for (const job of jobs) {
      const { userId } = job.data;
      const now = new Date();
      const result = await withUser(database.db, userId, async (tx) => {
        const criteria = await screenProfileOf(tx, userId, config.settings, now);
        const screened = await screenOffers(tx, userId, null, criteria, now);
        const scoring = await scoringContextOf(tx, userId, config.settings, now);
        return { ...screened, ...(await scoreOffers(tx, userId, null, scoring, now)) };
      });
      logger.info(result, 'offers screened and scored');
    }
  });
  logger.info({ sources: connectors.map((connector) => connector.name) }, 'collection ready');

  await boss.work<PushTestJob>(QUEUES.pushTest, async (jobs) => {
    if (!vapid) {
      logger.warn('push keys missing: test notification skipped');
      return;
    }
    for (const job of jobs) {
      const result = await sendTestNotification({ db: database.db, logger, vapid }, job.data);
      logger.info(result, 'test notification sent');
    }
  });

  await boss.work(QUEUES.maintenancePurge, async () => {
    const result = await purgeExpired(database.db, config.settings);
    const imports = await purgeImports(database.db, config.settings);
    const collected = await purgeCollection(database.db, config.settings);
    const recruiters = await purgeRecruiters(database.db, config.settings);
    const coach = await purgeCoach(database.db, config.settings);
    logger.info(
      { ...result, ...imports, ...collected, recruiters, coach },
      'expired records purged',
    );
  });

  // The Premium coach (ADR 0027): one reply per message of Mehdi, never retried (a doubt fails it).
  await ensureQueue(boss, QUEUES.coachReply, {
    expireInSeconds: Math.ceil(config.settings.ai.coach.staleAfterMs / 1000),
    retryLimit: 0,
  });
  await boss.work<CoachReplyJob>(QUEUES.coachReply, async (jobs) => {
    for (const job of jobs) {
      await replyToCoach({ db: database.db, ai, settings: config.settings, logger }, job.data);
    }
  });
  // The interview preparations and follow-up drafts of the coach, each line checked (ADR 0021).
  await ensureQueue(boss, QUEUES.coachDocument, {
    expireInSeconds: Math.ceil(config.settings.ai.coach.staleAfterMs / 1000),
    retryLimit: 0,
  });
  // Monday morning, after the summary of the week: the strategy note of the coach (ADR 0027).
  await ensureQueue(boss, QUEUES.coachStrategy, { expireInSeconds: 1800, retryLimit: 0 });
  await boss.schedule(QUEUES.coachStrategy, config.settings.ai.coach.strategy.cron, null, {
    tz: config.settings.plans.timeZone,
  });
  await boss.work(QUEUES.coachStrategy, async () => {
    await writeStrategyNotes({
      db: database.db,
      ai,
      settings: config.settings,
      logger,
      ...(notify ? { notify } : {}),
    });
  });
  await boss.work<CoachDocumentJob>(QUEUES.coachDocument, async (jobs) => {
    for (const job of jobs) {
      await writeCoachDocument(
        { db: database.db, ai, settings: config.settings, logger },
        job.data,
      );
    }
  });

  await boss.work<KeywordsProposeJob>(QUEUES.keywordsPropose, async (jobs) => {
    for (const job of jobs) {
      await proposeKeywords({ db: database.db, ai, settings: config.settings, logger }, job.data);
    }
  });

  const structurer = secrets.importKey
    ? startStructurer({
        db: database.db,
        ai,
        settings: config.settings,
        importKey: parseKey(secrets.importKey, 'import key'),
        identityKey: deriveKey(parseMasterKey(secrets.masterKey), 'identity'),
        logger,
      })
    : null;
  if (!structurer) logger.warn('import key missing: CV imports are not structured (pnpm setup:*)');

  logger.info('worker started');

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'shutting down');
    await structurer?.stop();
    await boss.stop({ graceful: true });
    await database.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void shutdown('SIGINT'));
  process.once('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error: unknown) => {
  process.stderr.write(
    `worker failed to start: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exit(1);
});

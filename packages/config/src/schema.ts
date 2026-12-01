import { z } from 'zod';

// Bounds only: every value lives in config/default.yaml (ADR 0005).

const origin = z.url({ protocol: /^https?$/ }).refine((value) => new URL(value).origin === value, {
  message: 'must be a bare origin such as https://host or http://localhost:5173',
});

const port = z.number().int().min(1).max(65535);

export const MAILPIT_HOSTS = ['127.0.0.1', 'localhost', 'mailpit'] as const;

/** Rubrics counted by the profile completeness (same list as @job4me/contracts). */
export const completenessRubrics = [
  'identity',
  'practical',
  'motivations',
  'targetJobs',
  'keywords',
  'experiences',
  'facts',
  'skills',
  'languages',
  'education',
] as const;

export const environmentSchema = z.enum(['development', 'test', 'production']);

const priceSchema = z.object({
  input: z.number().min(0),
  output: z.number().min(0),
  cacheRead: z.number().min(0),
  cacheWrite: z.number().min(0),
});

const aiTaskSchema = z.object({
  model: z.string().regex(/^claude-[a-z0-9-]+$/),
  maxTokens: z.number().int().min(256).max(64_000),
  effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']),
});
export type Environment = z.infer<typeof environmentSchema>;

/** One plan (specification, section 8; ADR 0026): its weekly quotas, AI cap, functions and price. */
const planSchema = z.object({
  /** Simulated price, VAT included, per month (euros). */
  priceEur: z.number().min(0).max(1000),
  /** Units a week, from Monday 00:00 (the time zone of `plans`). */
  quotas: z.object({
    /** Offers of 80 or more proposed (notified, on the home page). */
    proposedOffers: z.number().int().min(0).max(1000),
    /** Dossiers prepared: one complete dossier per offer (decision D1). */
    dossiers: z.number().int().min(0).max(1000),
    /** Real mails sent by Job4me, approved or automatic; neither follow-ups nor test mails. */
    mails: z.number().int().min(0).max(1000),
    /** Offers scored by Claude, quick scoring and detailed analysis together. */
    aiScoredOffers: z.number().int().min(0).max(100_000),
  }),
  /** AI spending of the account a week (euros), checked before every call (lot 2). */
  aiWeeklyCapEur: z.number().min(0).max(1000),
  features: z.object({
    coach: z.boolean(),
    /** Offers of 65 to 79 under another title that ask for the profile's skills. */
    roleSuggestions: z.boolean(),
  }),
});

/** Settings of one source (docs/SOURCES.md, section 0; ADR 0014). */
const sourceSettingsSchema = z.object({
  /** ISO weekdays of the scheduled passes, 1 = Monday (decision D3). */
  weekdays: z.array(z.number().int().min(1).max(7)).max(7),
  /** Pause between two requests to this source. */
  pauseMs: z.number().int().min(0).max(120_000),
  /** Time budget of the source within a pass: a slow source returns what it has read. */
  budgetMs: z.number().int().min(1000).max(900_000),
  /** Extra attempts after a network error or a 5xx, never after a 4xx: 0 for pages and LinkedIn. */
  retries: z.number().int().min(0).max(3),
  /** Result pages read per keyword (one in test mode). */
  maxPages: z.number().int().min(1).max(20),
  /** After a 403 or a 429, no call at all for this long (LinkedIn: 24). 0: the next pass tries. */
  cooldownHoursAfterBlock: z
    .number()
    .int()
    .min(0)
    .max(24 * 30),
  enabledByDefault: z.boolean(),
  /** Older ads are neither asked for nor kept (Actiris: 60 days, docs/SOURCES.md). */
  maxAgeDays: z.number().int().min(1).max(365).optional(),
  /** Values of this source only (page size, place name, quota reserve), checked by its connector. */
  params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});
export type SourceSettings = z.infer<typeof sourceSettingsSchema>;

const timeZoneSchema = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, 'must be an IANA time zone such as Europe/Brussels');

/** A setting Mehdi changes within a range of the configuration. */
const bounds = z
  .object({ min: z.number().int().min(0), max: z.number().int().min(0) })
  .refine((range) => range.min <= range.max, 'min must not exceed max');

export const settingsSchema = z
  .object({
    app: z.object({
      publicOrigin: origin,
      extraOrigins: z.array(origin).max(10),
      rpId: z.string().min(1).max(253),
      rpName: z.string().min(1).max(64),
      listenHost: z.string().min(1),
      listenPort: port,
    }),
    auth: z.object({
      session: z.object({
        idleTimeoutMinutes: z
          .number()
          .int()
          .min(5)
          .max(60 * 24 * 7),
        absoluteTimeoutHours: z
          .number()
          .int()
          .min(1)
          .max(24 * 30),
        reauthWindowMinutes: z.number().int().min(1).max(30),
        touchIntervalSeconds: z.number().int().min(5).max(3600),
      }),
      enrollmentLinkMinutes: z
        .number()
        .int()
        .min(5)
        .max(60 * 24),
      challengeMinutes: z.number().int().min(1).max(15),
      passwordStepMinutes: z.number().int().min(1).max(15),
      password: z.object({
        minLength: z.number().int().min(12).max(64),
        maxLength: z.number().int().min(64).max(1024),
        argon2: z.object({
          memoryKiB: z.number().int().min(19456).max(1048576),
          iterations: z.number().int().min(2).max(10),
          parallelism: z.number().int().min(1).max(16),
        }),
      }),
      lockout: z.object({
        threshold: z.number().int().min(3).max(20),
        baseDelaySeconds: z.number().int().min(10).max(3600),
        maxDelaySeconds: z
          .number()
          .int()
          .min(60)
          .max(60 * 60 * 24),
      }),
      rateLimit: z.object({
        authRequestsPerMinute: z.number().int().min(5).max(600),
      }),
      totp: z.object({
        issuer: z.string().min(1).max(64),
        window: z.number().int().min(0).max(2),
      }),
      recoveryCodes: z.object({
        count: z.number().int().min(8).max(16),
      }),
    }),
    http: z.object({
      bodyLimitBytes: z
        .number()
        .int()
        .min(1024)
        .max(10 * 1024 * 1024),
    }),
    mail: z.object({
      smtpHost: z.string().min(1),
      smtpPort: port,
      from: z.string().min(3).max(320),
      /** The alerts of Mehdi's alias, read with the read-only scope (decision D3, ADR 0025). */
      alerts: z.object({
        aliasSuffix: z.string().regex(/^\+[a-z0-9._-]{1,30}$/),
        /** The senders' domains: no other mail of the alias is ever read. */
        senders: z
          .array(z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/))
          .min(1)
          .max(30),
        /** The mails of the last days, read each day. */
        days: z.number().int().min(1).max(30),
        maxMessages: z.number().int().min(1).max(200),
      }),
      /** The link with Google and the test sends (ADR 0023). */
      gmail: z.object({
        /** How long a link's single-use state stays valid. */
        linkStateTtlMs: z
          .number()
          .int()
          .min(60_000)
          .max(30 * 60_000),
        linkRequestsPerMinute: z.number().int().min(1).max(30),
        /** Google's returns accepted per minute, from any address. */
        callbackRequestsPerMinute: z.number().int().min(1).max(120),
        testSendsPerHour: z.number().int().min(1).max(20),
      }),
    }),
    /** The plans Basic and Premium (phase 6 plan, section 3; ADR 0026). */
    plans: z.object({
      /** The plan of an account that never changed it (decision D1: Premium). */
      default: z.enum(['basic', 'premium']),
      /** Monday's proposal of the offers that waited (cron, in the time zone below). */
      proposalCron: z.string().min(9),
      /** The weeks of the cost report (Settings > Abonnement and `plans:cost`). */
      costWeeks: z.number().int().min(1).max(52),
      /** A change of plan is a simulated payment: never in commercial use (ADR 0026). */
      simulatedPayment: z.boolean(),
      /** The quotas start again every Monday at 00:00 in this time zone (specification, 8). */
      timeZone: timeZoneSchema,
      basic: planSchema,
      premium: planSchema,
    }),
    /** The sending rules (ADR 0024): Mehdi's values start from these and stay within bounds. */
    sending: z.object({
      defaults: z.object({
        minScore: z.number().int().min(0).max(100),
        windowDays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
        windowStartHour: z.number().int().min(0).max(23),
        windowEndHour: z.number().int().min(1).max(24),
        cancelDelayMinutes: z.number().int().min(1),
        companyIntervalDays: z.number().int().min(0),
      }),
      bounds: z.object({
        minScore: bounds,
        cancelDelayMinutes: bounds,
        companyIntervalDays: bounds,
      }),
      /** More than this many mails in an hour suspends the queue (Hypothèse). */
      suspendAbovePerHour: z.number().int().min(1).max(50),
      /** Mailboxes anyone may open: an address there needs Mehdi's approval. */
      freeMailDomains: z.array(z.string().min(3)).max(200),
      /** Excluded keywords Mehdi may keep, and their length. */
      maxExcludedKeywords: z.number().int().min(0).max(200),
      /** How often the queue looks for due mails (cron, Brussels time). */
      tickCron: z.string().min(9),
      /** A mail left « envoi en cours » longer than this may have left: Mehdi checks it. */
      staleSendingMinutes: z.number().int().min(1).max(1440),
      /** Working days without an answer before a follow-up is proposed (Hypothèse, ADR 0025). */
      followUpAfterWorkingDays: z.number().int().min(1).max(60),
      /** When the numbers of the week that ended reach the phone (cron, Brussels time). */
      weeklySummaryCron: z.string().min(9),
      /** How often the threads of the applications are read for an answer (read-only scope). */
      repliesCron: z.string().min(9),
      /** Applications sent longer ago than this are no longer watched for an answer. */
      repliesWithinDays: z.number().int().min(1).max(365),
      /** The recruiters' addresses are erased this long after an application's last change. */
      recipientRetentionDays: z.number().int().min(30).max(3650),
    }),
    push: z.object({
      vapidSubject: z
        .string()
        .regex(/^(mailto:\S+@\S+|https:\/\/\S+)$/, 'must be a mailto: or https: address'),
      testRequestsPerMinute: z.number().int().min(1).max(60),
    }),
    profile: z.object({
      defaultRadiusKm: z.number().int().min(1).max(300),
      maxTargetJobs: z.number().int().min(1).max(10),
      keywords: z.object({
        min: z.number().int().min(1).max(100),
        max: z.number().int().min(1).max(200),
        priority: z.number().int().min(1).max(50),
      }),
      completeness: z.record(
        z.enum(completenessRubrics),
        z.object({ weight: z.number().int().min(0).max(100), min: z.number().int().min(1) }),
      ),
    }),
    files: z.object({
      /** Directory of the files volume; imported files go under imports/ (ADR 0010). */
      dir: z.string().min(1),
    }),
    imports: z.object({
      maxFileBytes: z
        .number()
        .int()
        .min(1024)
        .max(50 * 1024 * 1024),
      uploadsPerHour: z.number().int().min(1).max(1000),
      listLimit: z.number().int().min(1).max(200),
      archive: z.object({
        maxEntries: z.number().int().min(1).max(100_000),
        maxTotalUncompressedBytes: z.number().int().min(1024),
        maxEntryUncompressedBytes: z.number().int().min(1024),
        maxCompressionRatio: z.number().min(1).max(1100),
        minRatioCheckBytes: z.number().int().min(0),
      }),
      maxPdfPages: z.number().int().min(1).max(1000),
      maxExtractedChars: z.number().int().min(1000),
      maxLinkedinRows: z.number().int().min(1),
      /** Extracted text and decided proposals are erased this long after the review. */
      extractedRetentionDays: z.number().int().min(1).max(365),
      extractor: z.object({
        pollIntervalMs: z.number().int().min(100).max(60_000),
        timeoutMs: z.number().int().min(1000).max(600_000),
        memoryMb: z.number().int().min(32).max(4096),
        maxAttempts: z.number().int().min(1).max(10),
        staleAfterMs: z.number().int().min(1000),
      }),
    }),
    ai: z.object({
      /**
       * The AI caps (ADR 0026): the week of an account against its plan's cap, and the month of
       * every account together against this one (decision D4 of phase 6).
       */
      caps: z.object({ globalMonthlyEur: z.number().min(0).max(10_000) }),
      /** Euros per dollar of Anthropic's prices, cautious (Hypothèse). */
      eurPerUsd: z.number().min(0.5).max(2),
      timeoutMs: z.number().int().min(5000).max(600_000),
      maxRetries: z.number().int().min(0).max(5),
      /** Characters per token when estimating a request before sending it (low = cautious). */
      charsPerToken: z.number().min(1).max(10),
      cvStructuring: aiTaskSchema,
      keywords: aiTaskSchema.extend({
        fallbacks: z.boolean(),
        requestsPerHour: z.number().int().min(1).max(100),
        /** A request still pending after this long no longer blocks a new one. */
        staleAfterMs: z.number().int().min(60_000),
      }),
      /** The letter and the mail written by Claude, then checked (ADR 0022 and 0021). */
      documents: z.object({
        writing: aiTaskSchema.extend({
          fallbacks: z.boolean(),
          requestsPerHour: z.number().int().min(1).max(100),
          /** A writing still pending after this long no longer blocks a new one. */
          staleAfterMs: z.number().int().min(60_000),
          /** The announcement's text sent, at most (without e-mail, phone number or link). */
          offerChars: z.number().int().min(200).max(10_000),
        }),
        check: aiTaskSchema,
        /** The CV of the dossier translated into the language of the letter (decision D3). */
        translation: aiTaskSchema,
      }),
      /** The Premium coach (phase 6 plan, section 7; ADR 0027): its model and its limits. */
      coach: z.object({
        chat: aiTaskSchema.extend({ fallbacks: z.boolean() }),
        /** The interview preparation: likely questions from the offer, answers from the facts. */
        interview: aiTaskSchema.extend({
          fallbacks: z.boolean(),
          /** The announcement's text sent, at most (without e-mail, phone number or link). */
          offerChars: z.number().int().min(200).max(10_000),
        }),
        /** A short follow-up mail, in the application's language. */
        followUp: aiTaskSchema.extend({ fallbacks: z.boolean() }),
        /** The check by Claude Haiku of every line that may leave Job4me (ADR 0021). */
        check: aiTaskSchema,
        /** The strategy note of the week (Premium): its numbers are the code's, checked. */
        strategy: aiTaskSchema.extend({
          /** When it is written (cron, Brussels time), after the summary of the week. */
          cron: z.string().min(9),
          /** The weeks its numbers cover. */
          weeks: z.number().int().min(1).max(26),
          /** Below this many applications sent in those weeks, no note and no request. */
          minApplications: z.number().int().min(0).max(100),
        }),
        /** Messages of Mehdi a day, from midnight in Brussels (Hypothèse). */
        messagesPerDay: z.number().int().min(1).max(500),
        messageChars: z.number().int().min(100).max(10_000),
        /** The latest messages of the conversation sent with each request. */
        historyMessages: z.number().int().min(0).max(100),
        /** The latest messages shown on the Coach screen. */
        shownMessages: z.number().int().min(1).max(1000),
        /** Interview preparations and follow-up drafts asked for in an hour, per account. */
        documentsPerHour: z.number().int().min(1).max(100),
        /** The reading file: the best offers of these weeks, the latest applications. */
        offers: z.number().int().min(0).max(100),
        offerWeeks: z.number().int().min(1).max(26),
        applications: z.number().int().min(0).max(200),
        /** A reply still queued or running after this long is given up. */
        staleAfterMs: z.number().int().min(60_000),
        /** The conversation is erased this long after each message (Hypothèse). */
        retentionDays: z.number().int().min(1).max(3650),
      }),
      structuring: z.object({
        pollIntervalMs: z.number().int().min(500).max(60_000),
        staleAfterMs: z.number().int().min(60_000),
      }),
      /**
       * Scoring by Claude (phase 3 plan, sections 7 bis and 8; ADR 0018): off by default
       * (decision D5); on, under the caps above. Every count and threshold of it lives here.
       */
      scoring: z.object({
        enabled: z.boolean(),
        /** A run still going after this long is considered lost; it is never run again. */
        staleAfterMs: z.number().int().min(60_000),
        quick: aiTaskSchema.extend({
          /** Offers per request. */
          batchSize: z.number().int().min(1).max(50),
          /** Characters of description sent per offer, contacts removed (decision D2). */
          descriptionChars: z.number().int().min(0).max(2000),
          /** Longer reasons are cut. */
          reasonChars: z.number().int().min(40).max(500),
          /** Offers scored per pass, in turn from each source; the rest waits. */
          perPass: z.number().int().min(0).max(5000),
          /** Offers Mehdi rated shown to Claude as the calibration of severity. */
          examples: z.number().int().min(0).max(20),
        }),
        detailed: aiTaskSchema.extend({
          fallbacks: z.boolean(),
          /** A quick score from this value gets the detailed analysis (SPEC: 70, Hypothèse). */
          threshold: z.number().int().min(0).max(100),
          descriptionChars: z.number().int().min(0).max(5000),
          perPass: z.number().int().min(0).max(500),
          /** With a blocking element, the score stays at or below this value. */
          blockerCap: z.number().int().min(0).max(100),
          /** At most this many strengths, gaps, blocking elements; keywords: twice as many. */
          maxFindings: z.number().int().min(1).max(20),
          findingChars: z.number().int().min(40).max(500),
        }),
        /**
         * A batch of at least `minBatch` offers whose every score is `jump` points or more above
         * the score without AI is suspect (threat 1): each of its offers is scored again alone.
         */
        suspect: z.object({
          minBatch: z.number().int().min(2).max(50),
          jump: z.number().int().min(1).max(100),
        }),
      }),
      /** USD per million tokens, by model; an unknown model (a fallback) is priced at `unknown`. */
      prices: z.record(z.string(), priceSchema),
      unknownModelPrice: priceSchema,
    }),
    /** Job offer collection (phase 2 plan; ADR 0013 to 0015). */
    collect: z.object({
      /** personal, or commercial: every source reserved for personal use is switched off. */
      usageMode: z.enum(['personal', 'commercial']),
      schedule: z.object({ cron: z.string().min(9), timeZone: timeZoneSchema }),
      /** A whole pass, every source included (docs/SOURCES.md, section 1.2). */
      passBudgetMs: z.number().int().min(10_000).max(3_600_000),
      /** A pass still running after this long is marked interrupted (the worker stopped). */
      staleAfterMs: z.number().int().min(60_000),
      http: z.object({
        userAgent: z.string().min(10).max(300),
        acceptLanguage: z.string().min(2).max(100),
        timeoutMs: z.number().int().min(1000).max(120_000),
        maxResponseBytes: z
          .number()
          .int()
          .min(1024)
          .max(50 * 1024 * 1024),
        maxRedirects: z.number().int().min(0).max(10),
        retryBaseMs: z.number().int().min(100).max(60_000),
      }),
      offers: z.object({
        maxDescriptionChars: z.number().int().min(100).max(10_000),
        /** An offer not seen for this long is deleted (ADR 0015). */
        retentionDays: z.number().int().min(7).max(3650),
        /**
         * A new posting is compared with the announcements seen this recently (ADR 0016): past
         * it, the same offer seen again is a new announcement.
         */
        historyDays: z.number().int().min(1).max(365),
        /** The deterministic filter sets aside an ad older than this, when its date is known. */
        maxAgeDays: z.number().int().min(1).max(365),
        listLimit: z.number().int().min(1).max(100),
      }),
      runs: z.object({
        /** Pass logs are kept this long (ADR 0015). */
        retentionDays: z.number().int().min(30).max(3650),
        /** Latest runs shown on each source of the Sources screen. */
        perSource: z.number().int().min(1).max(50),
        /** The window of the figures of each source (SPEC section 9: four weeks). */
        windowDays: z.number().int().min(1).max(365),
      }),
      /** Silent source (decision D4): what raises the alert. */
      mute: z.object({
        /** Previous runs whose median read count is the usual volume. */
        history: z.number().int().min(3).max(30),
        /** Below this usual volume, a drop says nothing (too few offers to judge). */
        minUsual: z.number().int().min(1).max(10_000),
        /** A run reading less than this share of the usual volume is a collapse. */
        collapseRatio: z.number().min(0).max(1),
      }),
      /**
       * Relevance by source and keyword (ADR 0028): the weeks shown, and the flag of a source or a
       * keyword that brought fewer than `minTop` offers of scoring.alert.threshold or more over
       * `flagDays`, once it has been running that long.
       */
      /** The career pages an account may follow (ADR 0028). */
      employerPages: z.object({ max: z.number().int().min(0).max(500) }),
      relevance: z.object({
        weeks: z.number().int().min(1).max(12),
        flagDays: z.number().int().min(7).max(365),
        minTop: z.number().int().min(1).max(100),
      }),
      manual: z.object({
        maxTextChars: z.number().int().min(100).max(50_000),
        addsPerHour: z.number().int().min(1).max(500),
      }),
      test: z.object({ requestsPerHour: z.number().int().min(1).max(60) }),
      /** Development and tests: the demo source (no request at all) replaces the real ones. */
      demoSource: z.boolean(),
      /**
       * The city of the sites searched by city name (StepStone, Talent.com), and the centre of
       * the searches around a point (Forem) while the profile's base city is not found in the
       * localities (ADR 0017).
       */
      area: z.object({
        name: z.string().min(1).max(100),
        lat: z.number().min(49).max(52),
        lon: z.number().min(2).max(7),
      }),
      sources: z.record(z.string().regex(/^[a-z][a-z0-9_]{1,31}$/), sourceSettingsSchema),
    }),
    /** Scoring (phase 3 plan, sections 7 to 9). */
    scoring: z.object({
      /** The scoring without AI (plan, section 7): weights of its parts, 100 in all, and penalties. */
      rules: z.object({
        weights: z.object({
          title: z.number().int().min(0).max(100),
          skills: z.number().int().min(0).max(100),
          languages: z.number().int().min(0).max(100),
          distance: z.number().int().min(0).max(100),
          contract: z.number().int().min(0).max(100),
          freshness: z.number().int().min(0).max(100),
        }),
        penalties: z.object({
          excludedSector: z.number().int().min(0).max(100),
          rejectedTitle: z.number().int().min(0).max(100),
        }),
      }),
      /** The reference set (plan, section 9; decision D1): Mehdi's ratings measure the scorings. */
      reference: z.object({
        goal: z.number().int().min(1).max(500),
        /** A scoring is good under this mean gap (SPEC: 10 points, Hypothèse). */
        maxMeanGap: z.number().min(0).max(100),
        /** The title filter is measured on the offers rated this much or more (SPEC: 60). */
        filterRating: z.number().int().min(0).max(100),
        /** It may set aside at most this share of them (SPEC: 5 %, Hypothèse). */
        maxFilterRejected: z.number().min(0).max(1),
        /** A measure still running after this long is failed; the command stops waiting. */
        timeoutMs: z.number().int().min(10_000),
      }),
      /**
       * The selection (ADR 0026; decision D7): offers reaching the threshold are proposed within
       * the plan's weekly quota, and named once by a notification.
       */
      alert: z.object({
        threshold: z.number().int().min(0).max(100),
        /** An offer first seen within these days may still be proposed (the surplus waits). */
        freshDays: z.number().int().min(1).max(60),
      }),
      /** Roles that may interest (Premium): a band of scores, another title, shared skills. */
      roles: z.object({
        minScore: z.number().int().min(0).max(100),
        maxScore: z.number().int().min(0).max(100),
        minSkills: z.number().int().min(1).max(20),
        limit: z.number().int().min(1).max(100),
      }),
      /** The weights of the detailed grid, 100 in all (SPEC, section 5); the profile may change them. */
      defaultWeights: z.object({
        skills: z.number().int().min(0).max(100),
        experience: z.number().int().min(0).max(100),
        languages: z.number().int().min(0).max(100),
        practical: z.number().int().min(0).max(100),
        sector: z.number().int().min(0).max(100),
        motivations: z.number().int().min(0).max(100),
      }),
    }),
    /** Application documents (phase 4 plan; ADR 0020): rendered on demand, bounded. */
    documents: z.object({
      /** PDF and DOCX exports per minute and account: each one is a rendering. */
      exportsPerMinute: z.number().int().min(1).max(600),
    }),
    /** Geography (ADR 0017; docs/SOURCES.md, section 1.7). */
    geo: z.object({
      /** Road distance from the straight line: 1.25 on average in Belgium. */
      roadFactor: z.number().min(1).max(3),
      /** A place name carried by two places further apart than this is not guessed. */
      ambiguityKm: z.number().min(1).max(100),
      /** Four figures in this range are years, not postal codes. */
      yearsFrom: z.number().int().min(1000).max(9999),
      yearsTo: z.number().int().min(1000).max(9999),
    }),
    /** The account's own data (ADR 0029): its export. */
    account: z.object({
      /** Exports made a minute per account, after a fresh sign-in. */
      exportPerMinute: z.number().int().min(1).max(10),
      /** Export requests a minute per account, refused ones included: against abuse. */
      attemptsPerMinute: z.number().int().min(1).max(100),
    }),
    backups: z.object({
      /** The most recent backups kept, then one a week for this many weeks (ADR 0012). */
      keepDaily: z.number().int().min(1).max(365),
      keepWeekly: z.number().int().min(0).max(520),
    }),
    worker: z.object({
      purgeCron: z.string().min(9),
      expiredSessionRetentionDays: z.number().int().min(1).max(365),
      consumedTokenRetentionDays: z.number().int().min(1).max(365),
    }),
  })
  .superRefine((settings, ctx) => {
    // The sending defaults sit within their bounds, and the window opens before it closes.
    const { defaults, bounds: limits } = settings.sending;
    for (const name of ['minScore', 'cancelDelayMinutes', 'companyIntervalDays'] as const) {
      if (defaults[name] < limits[name].min || defaults[name] > limits[name].max) {
        ctx.addIssue({
          code: 'custom',
          path: ['sending', 'defaults', name],
          message: `must be within ${limits[name].min} and ${limits[name].max}`,
        });
      }
    }
    if (defaults.windowStartHour >= defaults.windowEndHour) {
      ctx.addIssue({
        code: 'custom',
        path: ['sending', 'defaults', 'windowEndHour'],
        message: 'must come after windowStartHour',
      });
    }
    if (settings.plans.simulatedPayment && settings.collect.usageMode === 'commercial') {
      ctx.addIssue({
        code: 'custom',
        path: ['plans', 'simulatedPayment'],
        message: 'must be false in commercial use: a real payment is needed to open Job4me',
      });
    }
    const weights = Object.values(settings.profile.completeness).reduce(
      (sum, rubric) => sum + rubric.weight,
      0,
    );
    if (weights !== 100) {
      ctx.addIssue({
        code: 'custom',
        path: ['profile', 'completeness'],
        message: `weights must add up to 100, not ${weights}`,
      });
    }
    const { extractor } = settings.imports;
    if (extractor.staleAfterMs <= extractor.timeoutMs) {
      ctx.addIssue({
        code: 'custom',
        path: ['imports', 'extractor', 'staleAfterMs'],
        message: 'must be greater than timeoutMs, or a running extraction would be started twice',
      });
    }
    if (settings.collect.staleAfterMs <= settings.collect.passBudgetMs) {
      ctx.addIssue({
        code: 'custom',
        path: ['collect', 'staleAfterMs'],
        message: 'must be greater than passBudgetMs, or a running pass would be marked interrupted',
      });
    }
    if (settings.auth.lockout.maxDelaySeconds < settings.auth.lockout.baseDelaySeconds) {
      ctx.addIssue({
        code: 'custom',
        path: ['auth', 'lockout', 'maxDelaySeconds'],
        message: 'must be greater than or equal to baseDelaySeconds',
      });
    }
    const host = new URL(settings.app.publicOrigin).hostname;
    if (host !== settings.app.rpId && !host.endsWith(`.${settings.app.rpId}`)) {
      ctx.addIssue({
        code: 'custom',
        path: ['app', 'rpId'],
        message: `must be the host of publicOrigin (${host}) or one of its parent domains`,
      });
    }
  });

export type Settings = z.infer<typeof settingsSchema>;

export interface Secrets {
  /** Runtime connection string (job4me_app role). */
  databaseUrl: string;
  /** Owner connection string, used by migrations only. */
  databaseOwnerUrl: string | undefined;
  /** 32-byte master key, base64. */
  masterKey: string;
  /** Isolated extractor's connection string (job4me_extractor role), for migrations and tests. */
  databaseExtractorUrl: string | undefined;
  /** 32-byte key of imported files and extracted texts, base64 (ADR 0010), apart from the master key. */
  importKey: string | undefined;
  /** Claude API key (ADR 0009): on the home machine only; empty or absent, the AI is off. */
  anthropicApiKey: string | undefined;
  /** Keys of the job sources that need one (ADR 0014): empty or absent, the source is skipped. */
  sourceKeys: Record<string, string | undefined>;
  vapidPublicKey: string | undefined;
  vapidPrivateKey: string | undefined;
  /**
   * The OAuth client of Mehdi's Google Cloud project, the JSON file the console downloads
   * (ADR 0023): on the home machine only; empty or absent, no mailbox can be linked.
   */
  googleOAuthClient: string | undefined;
}

/** What the isolated extractor receives (ADR 0010): never the master key. */
export interface ExtractorSecrets {
  databaseUrl: string;
  importKey: string;
}

export interface Config {
  env: Environment;
  settings: Settings;
  /** Origins accepted on state-changing requests and WebAuthn ceremonies. */
  allowedOrigins: string[];
}

import type { Config } from '@job4me/config';
import type { ApplicationStatus, HeldReason } from '@job4me/contracts';
import {
  and,
  type ApplicationRow,
  type Database,
  eq,
  lt,
  lte,
  recordAudit,
  schema,
  type Transaction,
  withUser,
} from '@job4me/db';
import { mailText } from '@job4me/documents';
import { resources } from '@job4me/i18n';
import type { Logger } from '@job4me/logger';
import {
  type Attachment,
  type GoogleClientFile,
  type GoogleOAuth,
  MailError,
  type MailTransport,
  type OutgoingMail,
} from '@job4me/mail';
import {
  fileName,
  headerOf,
  letterDate,
  renderCvDocx,
  renderCvPdf,
  renderLetterDocx,
  renderLetterPdf,
} from '@job4me/render';
import {
  accessTokenFor,
  evaluateApplication,
  inWindow,
  loadIdentity,
  MailboxError,
  mailboxOf,
  mailsSentSince,
  maySchedule,
  nextInWindow,
  type Pieces,
  rulesOf,
  type StoredRules,
  windowRules,
  writeRules,
} from '@job4me/sending';
import type { PushMessage } from '../notify';

// The sending queue (phase 5 plan, section 5; ADR 0024): the only code that calls the
// transport. Every minute, for each account: a mail left « envoi en cours » too long goes to
// « à vérifier »; in automatic mode, what passes every rule is scheduled; then each due mail is
// checked again, marked « envoi en cours » before the call, and sent once. Never retried.

export interface SendDeps {
  db: Database;
  config: Config;
  logger: Logger;
  keys: { mailToken: Buffer; identity: Buffer };
  mail: { transport: MailTransport; google: GoogleOAuth; client: GoogleClientFile };
  notify?: (userId: string, message: PushMessage) => Promise<unknown>;
  /** Injectable clock for tests. */
  now?: () => Date;
}

const HOUR_MS = 3_600_000;
const texts = () => resources.fr.translation;
const fill = (template: string, values: Record<string, string>) =>
  Object.entries(values).reduce(
    (text, [key, value]) => text.replaceAll(`{{${key}}}`, value),
    template,
  );

function brussels(date: Date) {
  return new Intl.DateTimeFormat('fr-BE', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Europe/Brussels',
  }).format(date);
}

async function notify(deps: SendDeps, userId: string, message: PushMessage) {
  if (!deps.notify) return;
  try {
    await deps.notify(userId, message);
  } catch (error) {
    deps.logger.warn(
      { err: error instanceof Error ? error.message : 'unknown' },
      'sending notification failed',
    );
  }
}

/** One change of status: the row, its history line and the audit, in the same transaction. */
async function move(
  tx: Transaction,
  row: ApplicationRow,
  to: ApplicationStatus,
  actor: 'rule' | 'service',
  values: Partial<typeof schema.applications.$inferInsert>,
  now: Date,
  audit: {
    action: string;
    outcome?: 'success' | 'failure';
    metadata?: Record<string, string | number | boolean | null>;
  },
) {
  await tx
    .update(schema.applications)
    .set({ ...values, status: to, updatedAt: now })
    .where(and(eq(schema.applications.id, row.id), eq(schema.applications.userId, row.userId)));
  if (to !== row.status) {
    await tx.insert(schema.applicationEvents).values({
      userId: row.userId,
      applicationId: row.id,
      fromStatus: row.status,
      toStatus: to,
      actor,
    });
  }
  await recordAudit(tx, {
    actorType: 'system',
    actorUserId: row.userId,
    action: audit.action,
    outcome: audit.outcome ?? 'success',
    targetType: 'application',
    targetId: row.id,
    ...(audit.metadata ? { metadata: audit.metadata } : {}),
  });
}

/** Back to Mehdi's approval, with the reasons: nothing leaves on its own after a hold. */
function hold(tx: Transaction, row: ApplicationRow, reasons: HeldReason[], now: Date) {
  return move(
    tx,
    row,
    'awaiting_approval',
    'rule',
    { scheduledAt: null, approvedAt: null, heldAt: now, heldReasons: reasons, sendingAt: null },
    now,
    {
      action: 'application.held',
      outcome: 'failure',
      metadata: { reasons: reasons.map((reason) => reason.name).join(',') },
    },
  );
}

async function mailboxReady(deps: SendDeps, tx: Transaction, userId: string) {
  if (deps.mail.transport.kind !== 'gmail') return true;
  const box = await mailboxOf(tx, userId);
  return Boolean(box && !box.invalidAt);
}

/** « Name <address> » or a bare address: the development sender of the configuration. */
function senderOf(value: string): OutgoingMail['from'] {
  const match = /^(.*)<([^<>]+)>\s*$/.exec(value);
  if (!match) return { address: value.trim() };
  const name = (match[1] ?? '').trim();
  return { ...(name ? { name } : {}), address: (match[2] ?? '').trim() };
}

/** The attachments, rendered now from the current versions (ADR 0024). */
async function attachmentsOf(
  deps: SendDeps,
  userId: string,
  row: ApplicationRow,
  pieces: Pieces,
  rules: StoredRules,
  now: Date,
): Promise<{ attachments: Attachment[]; name: string | null }> {
  const identity = await withUser(deps.db, userId, (tx) =>
    loadIdentity(tx, deps.keys.identity, userId),
  );
  const cv = pieces.cv.content;
  const letter = pieces.letter.content;
  const cvHeader = headerOf(identity, { licences: cv.header.licences, language: cv.language });
  const letterHeader = headerOf(identity, { licences: false, language: letter.language });
  const dated = letterDate(identity.commune, now, letter.language);
  const cvName = `CV - ${row.offerTitle}`;
  const letterName = `Lettre - ${row.offerTitle}`;
  const attachments: Attachment[] = [
    {
      filename: fileName(cvName, 'pdf'),
      contentType: 'application/pdf',
      content: await renderCvPdf(cv, cvHeader),
    },
    {
      filename: fileName(letterName, 'pdf'),
      contentType: 'application/pdf',
      content: await renderLetterPdf(letter, letterHeader, dated),
    },
  ];
  if (rules.attachDocx) {
    const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    attachments.push(
      {
        filename: fileName(cvName, 'docx'),
        contentType: docx,
        content: await renderCvDocx(cv, cvHeader),
      },
      {
        filename: fileName(letterName, 'docx'),
        contentType: docx,
        content: await renderLetterDocx(letter, letterHeader, dated),
      },
    );
  }
  return { attachments, name: identity.fullName?.trim() || null };
}

/**
 * Whether the mail surely did not leave: a refusal before Gmail took it. A timeout, a lost
 * connection or a server error may hide a mail that left: then « à vérifier », never again.
 */
function surelyNotSent(error: unknown): boolean {
  if (error instanceof MailboxError) return true;
  if (!(error instanceof MailError)) return false;
  if (error.code === 'google_unavailable') return false;
  if (error.code === 'send_failed') return error.status !== undefined && error.status < 500;
  return true;
}

export type SendOutcome = 'skipped' | 'held' | 'rescheduled' | 'suspended' | 'sent' | 'to_verify';

/** One due mail: checked again, marked « envoi en cours », sent once, recorded. */
export async function sendOne(
  deps: SendDeps,
  userId: string,
  applicationId: string,
): Promise<SendOutcome> {
  const now = (deps.now ?? (() => new Date()))();
  const settings = deps.config.settings;
  const prepared = await withUser(deps.db, userId, async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.applications)
      .where(and(eq(schema.applications.id, applicationId), eq(schema.applications.userId, userId)))
      .for('update', { skipLocked: true });
    if (!row || row.status !== 'scheduled' || !row.scheduledAt || row.scheduledAt > now) {
      return { kind: 'skipped' as const };
    }
    const { evaluation, rules, pieces } = await evaluateApplication(tx, {
      userId,
      row,
      settings,
      now,
      mailboxReady: await mailboxReady(deps, tx, userId),
    });
    // Every guard, always; the gates too for a mail the rules scheduled without Mehdi.
    if (!maySchedule(evaluation, row.approvedAt !== null) || !pieces) {
      const reasons = [...evaluation.guards, ...(row.approvedAt ? [] : evaluation.gates)];
      await hold(
        tx,
        row,
        reasons.length > 0 ? reasons : [{ name: 'pieces', detail: 'not_ready' }],
        now,
      );
      return { kind: 'held' as const, row };
    }
    const window = windowRules(rules).window;
    if (!inWindow(now, window)) {
      const next = nextInWindow(now, window);
      if (!next) {
        await hold(tx, row, [{ name: 'window' }], now);
        return { kind: 'held' as const, row };
      }
      await tx
        .update(schema.applications)
        .set({ scheduledAt: next, updatedAt: now })
        .where(and(eq(schema.applications.id, row.id), eq(schema.applications.userId, userId)));
      return { kind: 'rescheduled' as const };
    }
    // An anomaly: more mails within an hour than the configuration allows, test ones included.
    const lastHour = await mailsSentSince(tx, userId, new Date(now.getTime() - HOUR_MS), {
      realOnly: false,
    });
    if (lastHour >= settings.sending.suspendAbovePerHour) {
      await writeRules(tx, userId, settings, { suspendedAt: now }, now);
      await recordAudit(tx, {
        actorType: 'system',
        actorUserId: userId,
        action: 'sending.suspended',
        outcome: 'success',
        metadata: { lastHour },
      });
      await hold(tx, row, [{ name: 'suspended' }], now);
      return { kind: 'suspended' as const, row };
    }
    // « Envoi en cours » before any call: a crash from here on leaves it « à vérifier ».
    await move(tx, row, 'sending', 'service', { sendingAt: now }, now, {
      action: 'application.sending',
    });
    return { kind: 'ready' as const, row, rules, pieces };
  });

  if (prepared.kind === 'skipped' || prepared.kind === 'rescheduled') return prepared.kind;
  const t = texts().notifications;
  if (prepared.kind === 'held' || prepared.kind === 'suspended') {
    await notify(
      deps,
      userId,
      prepared.kind === 'suspended'
        ? {
            title: t.sendSuspendedTitle,
            body: fill(t.sendSuspendedBody, {
              count: String(settings.sending.suspendAbovePerHour),
            }),
            url: '/settings/sending',
          }
        : {
            title: t.sendHeldTitle,
            body: fill(t.sendHeldBody, { title: prepared.row.offerTitle }),
            url: `/applications/${prepared.row.id}`,
          },
    );
    return prepared.kind;
  }

  const { row, rules, pieces } = prepared;
  try {
    let from: OutgoingMail['from'];
    let auth: { accessToken: string } | undefined;
    let ownAddress: string;
    const { attachments, name } = await attachmentsOf(deps, userId, row, pieces, rules, now);
    if (deps.mail.transport.kind === 'gmail') {
      const token = await accessTokenFor({
        db: deps.db,
        keys: deps.keys,
        google: deps.mail.google,
        client: deps.mail.client,
        userId,
        now,
      });
      from = { ...(name ? { name } : {}), address: token.row.address };
      auth = { accessToken: token.accessToken };
      ownAddress = token.row.address;
    } else {
      from = senderOf(settings.mail.from);
      const [user] = await deps.db
        .select({ email: schema.users.email })
        .from(schema.users)
        .where(eq(schema.users.id, userId));
      const box = await withUser(deps.db, userId, (tx) => mailboxOf(tx, userId));
      ownAddress = box?.address ?? user?.email ?? from.address;
    }
    const recipient = row.recipient ?? '';
    // Test mode (default): to Mehdi's own address, the subject and the first line say so.
    const to = rules.testMode ? ownAddress : recipient;
    const mail = mailText(pieces.mail.content, name);
    const subject = pieces.mail.content.subject.text;
    const sent = await deps.mail.transport.send(
      {
        from,
        to,
        subject: rules.testMode ? `${texts().mail.testPrefix}${subject}` : subject,
        text: rules.testMode
          ? `${fill(texts().mail.testNotice, { to: recipient })}\n\n${mail}`
          : mail,
        attachments,
      },
      auth,
    );
    const versions = {
      cv: pieces.cv.version,
      letter: pieces.letter.version,
      mail: pieces.mail.version,
    };
    await withUser(deps.db, userId, (tx) =>
      move(
        tx,
        { ...row, status: 'sending' },
        'sent',
        'service',
        {
          sentAt: now,
          sentTo: to,
          sentInTestMode: rules.testMode,
          sentVersions: versions,
          gmailMessageId: sent.messageId,
          gmailThreadId: sent.threadId,
          sendingAt: null,
        },
        now,
        {
          action: 'application.sent',
          metadata: {
            testMode: rules.testMode,
            transport: deps.mail.transport.kind,
            approved: row.approvedAt !== null,
            cv: versions.cv,
            letter: versions.letter,
            mail: versions.mail,
            attachments: attachments.length,
          },
        },
      ),
    );
    await notify(deps, userId, {
      title: t.sendSentTitle,
      body: rules.testMode
        ? fill(t.sendTestBody, { title: row.offerTitle })
        : fill(t.sendSentBody, { title: row.offerTitle, to }),
      url: `/applications/${row.id}`,
    });
    return 'sent';
  } catch (error) {
    const code =
      error instanceof MailboxError || error instanceof MailError ? error.code : 'unexpected';
    deps.logger.warn({ code }, 'sending failed');
    if (surelyNotSent(error)) {
      await withUser(deps.db, userId, (tx) =>
        hold(tx, { ...row, status: 'sending' }, [{ name: 'send_failed', detail: code }], now),
      );
      await notify(deps, userId, {
        title: t.sendHeldTitle,
        body: fill(t.sendHeldBody, { title: row.offerTitle }),
        url: `/applications/${row.id}`,
      });
      return 'held';
    }
    await withUser(deps.db, userId, (tx) =>
      move(tx, { ...row, status: 'sending' }, 'to_verify', 'service', {}, now, {
        action: 'application.to_verify',
        outcome: 'failure',
        metadata: { code },
      }),
    );
    await notify(deps, userId, {
      title: t.sendVerifyTitle,
      body: fill(t.sendVerifyBody, { title: row.offerTitle }),
      url: `/applications/${row.id}`,
    });
    return 'to_verify';
  }
}

/** In automatic mode, a waiting mail that passes every rule is scheduled without Mehdi. */
async function scheduleAutomatic(deps: SendDeps, userId: string, now: Date) {
  const settings = deps.config.settings;
  const scheduled = await withUser(deps.db, userId, async (tx) => {
    const rules = await rulesOf(tx, userId, settings);
    if (!rules.automatic || rules.stoppedAt || rules.suspendedAt) return [];
    // Only mails never held: once a rule held one, or Mehdi cancelled it, it waits for him.
    const waiting = await tx
      .select()
      .from(schema.applications)
      .where(
        and(
          eq(schema.applications.userId, userId),
          eq(schema.applications.channel, 'mail'),
          eq(schema.applications.status, 'awaiting_approval'),
        ),
      );
    const done: { row: ApplicationRow; at: Date }[] = [];
    for (const row of waiting.filter((candidate) => !candidate.heldAt && !candidate.approvedAt)) {
      const { evaluation } = await evaluateApplication(tx, {
        userId,
        row,
        settings,
        now,
        mailboxReady: await mailboxReady(deps, tx, userId),
      });
      const at = nextInWindow(
        new Date(now.getTime() + rules.cancelDelayMinutes * 60_000),
        windowRules(rules).window,
      );
      if (!maySchedule(evaluation, false) || !at) {
        await hold(tx, row, [...evaluation.guards, ...evaluation.gates], now);
        continue;
      }
      await move(
        tx,
        row,
        'scheduled',
        'rule',
        { scheduledAt: at, heldAt: null, heldReasons: null },
        now,
        {
          action: 'application.scheduled',
          metadata: { scheduledAt: at.toISOString(), testMode: rules.testMode },
        },
      );
      done.push({ row, at });
    }
    return done;
  });
  const t = texts().notifications;
  for (const { row, at } of scheduled) {
    await notify(deps, userId, {
      title: t.sendScheduledTitle,
      body: fill(t.sendScheduledBody, { title: row.offerTitle, date: brussels(at) }),
      url: `/applications/${row.id}`,
    });
  }
}

/** A mail left « envoi en cours » past the delay may have left: Mehdi checks, nothing resends. */
async function verifyStale(deps: SendDeps, userId: string, now: Date) {
  const limit = new Date(now.getTime() - deps.config.settings.sending.staleSendingMinutes * 60_000);
  const stale = await withUser(deps.db, userId, async (tx) => {
    const rows = await tx
      .select()
      .from(schema.applications)
      .where(
        and(
          eq(schema.applications.userId, userId),
          eq(schema.applications.status, 'sending'),
          lt(schema.applications.sendingAt, limit),
        ),
      )
      .for('update', { skipLocked: true });
    for (const row of rows) {
      await move(tx, row, 'to_verify', 'service', {}, now, {
        action: 'application.to_verify',
        outcome: 'failure',
        metadata: { code: 'stale' },
      });
    }
    return rows;
  });
  const t = texts().notifications;
  for (const row of stale) {
    await notify(deps, userId, {
      title: t.sendVerifyTitle,
      body: fill(t.sendVerifyBody, { title: row.offerTitle }),
      url: `/applications/${row.id}`,
    });
  }
}

/** One account's turn of the queue. */
export async function tickFor(deps: SendDeps, userId: string) {
  const now = (deps.now ?? (() => new Date()))();
  await verifyStale(deps, userId, now);
  await scheduleAutomatic(deps, userId, now);
  const due = await withUser(deps.db, userId, (tx) =>
    tx
      .select({ id: schema.applications.id })
      .from(schema.applications)
      .where(
        and(
          eq(schema.applications.userId, userId),
          eq(schema.applications.status, 'scheduled'),
          lte(schema.applications.scheduledAt, now),
        ),
      )
      .orderBy(schema.applications.scheduledAt),
  );
  // One mail at a time: each one is checked against the mails sent just before it.
  for (const { id } of due) await sendOne(deps, userId, id);
}

/** Every minute: each active account, in turn. */
export async function sendingTick(deps: SendDeps) {
  const users = await deps.db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.status, 'active'));
  for (const user of users) {
    try {
      await tickFor(deps, user.id);
    } catch (error) {
      deps.logger.error({ err: error }, 'sending tick failed');
    }
  }
}

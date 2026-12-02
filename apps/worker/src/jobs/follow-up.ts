import { randomUUID } from 'node:crypto';
import type { HeldReason } from '@job4me/contracts';
import { and, eq, isNotNull, isNull, lt, lte, recordAudit, schema, withUser } from '@job4me/db';
import { buildFollowUp, labelsOf } from '@job4me/documents';
import { MailError, type OutgoingMail } from '@job4me/mail';
import {
  accessTokenFor,
  addWorkingDays,
  inWindow,
  loadIdentity,
  loadPieces,
  MailboxError,
  mailboxOf,
  nextInWindow,
  rulesOf,
  sendsSince,
  windowRules,
  writeRules,
} from '@job4me/sending';
import {
  fill,
  HOUR_MS,
  mailboxReady,
  mailOf,
  move,
  notify,
  type SendDeps,
  senderOf,
  surelyNotSent,
  texts,
} from './send';

// The follow-up (phase 5 plan, section 6; ADR 0025): proposed after 7 working days without an
// answer, once; a short mail from a template, in the application's language, in the same thread,
// by the same queue and its guards. A site application only gets the reminder.

/** Applications sent long enough ago, still without an answer: the follow-up is proposed. */
export async function proposeFollowUps(deps: SendDeps, userId: string, now: Date) {
  const days = deps.config.settings.sending.followUpAfterWorkingDays;
  const proposed = await withUser(deps.db, userId, async (tx) => {
    const sent = await tx
      .select()
      .from(schema.applications)
      .where(
        and(
          eq(schema.applications.userId, userId),
          eq(schema.applications.status, 'sent'),
          isNull(schema.applications.followUpStatus),
          isNotNull(schema.applications.sentAt),
        ),
      );
    const due = sent.filter((row) => addWorkingDays(row.sentAt!, days) <= now);
    for (const row of due) {
      await tx
        .update(schema.applications)
        .set({ followUpStatus: 'proposed', followUpProposedAt: now, updatedAt: now })
        .where(and(eq(schema.applications.id, row.id), eq(schema.applications.userId, userId)));
      await recordAudit(tx, {
        actorType: 'system',
        actorUserId: userId,
        action: 'application.follow_up_proposed',
        outcome: 'success',
        targetType: 'application',
        targetId: row.id,
        metadata: { channel: row.channel },
      });
    }
    return due;
  });
  if (proposed.length > 0) {
    const t = texts().notifications;
    await notify(deps, userId, {
      title: t.followUpTitle,
      body: (proposed.length === 1 ? t.followUpBody_one : t.followUpBody_other)
        .replace('{{count}}', String(proposed.length))
        .replace('{{title}}', proposed[0]!.offerTitle),
      url: proposed.length === 1 ? `/applications/${proposed[0]!.id}` : '/applications',
    });
  }
}

/** The follow-ups due now. */
export async function dueFollowUps(deps: SendDeps, userId: string, now: Date) {
  const rows = await withUser(deps.db, userId, (tx) =>
    tx
      .select({ id: schema.applications.id })
      .from(schema.applications)
      .where(
        and(
          eq(schema.applications.userId, userId),
          eq(schema.applications.followUpStatus, 'scheduled'),
          lte(schema.applications.followUpScheduledAt, now),
        ),
      ),
  );
  return rows.map((row) => row.id);
}

/** A follow-up left « envoi en cours » past the delay may have left: Mehdi checks. */
export async function verifyStaleFollowUps(deps: SendDeps, userId: string, now: Date) {
  const limit = new Date(now.getTime() - deps.config.settings.sending.staleSendingMinutes * 60_000);
  const stale = await withUser(deps.db, userId, async (tx) => {
    const rows = await tx
      .update(schema.applications)
      .set({ followUpStatus: 'to_verify', updatedAt: now })
      .where(
        and(
          eq(schema.applications.userId, userId),
          eq(schema.applications.followUpStatus, 'sending'),
          lt(schema.applications.followUpSendingAt, limit),
        ),
      )
      .returning();
    for (const row of rows) {
      await recordAudit(tx, {
        actorType: 'system',
        actorUserId: userId,
        action: 'application.follow_up_to_verify',
        outcome: 'failure',
        targetType: 'application',
        targetId: row.id,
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

export type FollowUpOutcome =
  'skipped' | 'declined' | 'held' | 'rescheduled' | 'suspended' | 'sent' | 'to_verify';

/** One due follow-up: the guards again, « envoi en cours » before the call, sent once. */
export async function sendFollowUp(
  deps: SendDeps,
  userId: string,
  applicationId: string,
): Promise<FollowUpOutcome> {
  const now = (deps.now ?? (() => new Date()))();
  const settings = deps.config.settings;
  const held = (reasons: HeldReason[]) => ({
    followUpStatus: 'proposed',
    followUpScheduledAt: null,
    heldAt: now,
    heldReasons: reasons,
    updatedAt: now,
  });
  const prepared = await withUser(deps.db, userId, async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.applications)
      .where(and(eq(schema.applications.id, applicationId), eq(schema.applications.userId, userId)))
      .for('update', { skipLocked: true });
    if (
      !row ||
      row.followUpStatus !== 'scheduled' ||
      !row.followUpScheduledAt ||
      row.followUpScheduledAt > now
    ) {
      return { kind: 'skipped' as const };
    }
    const where = and(eq(schema.applications.id, row.id), eq(schema.applications.userId, userId));
    // An answer came, or Mehdi moved it on: no follow-up any more.
    if (row.status !== 'sent' || row.channel !== 'mail' || !row.sentAt) {
      await tx
        .update(schema.applications)
        .set({ followUpStatus: 'declined', followUpScheduledAt: null, updatedAt: now })
        .where(where);
      return { kind: 'declined' as const };
    }
    const rules = await rulesOf(tx, userId, settings);
    const guards: HeldReason[] = [
      ...(rules.stoppedAt ? [{ name: 'stopped' as const }] : []),
      ...(rules.suspendedAt ? [{ name: 'suspended' as const }] : []),
      ...((await mailboxReady(deps, tx, userId)) ? [] : [{ name: 'mailbox' as const }]),
    ];
    if (guards.length > 0) {
      await tx.update(schema.applications).set(held(guards)).where(where);
      return { kind: 'held' as const, row };
    }
    const window = windowRules(rules).window;
    if (!inWindow(now, window)) {
      const next = nextInWindow(now, window);
      await tx
        .update(schema.applications)
        .set(next ? { followUpScheduledAt: next, updatedAt: now } : held([{ name: 'window' }]))
        .where(where);
      return next ? { kind: 'rescheduled' as const } : { kind: 'held' as const, row };
    }
    if (
      (await sendsSince(tx, userId, new Date(now.getTime() - HOUR_MS))) >=
      settings.sending.suspendAbovePerHour
    ) {
      await writeRules(tx, userId, settings, { suspendedAt: now }, now);
      await tx
        .update(schema.applications)
        .set(held([{ name: 'suspended' }]))
        .where(where);
      return { kind: 'suspended' as const, row };
    }
    const pieces = row.dossierId ? await loadPieces(tx, userId, row.dossierId) : null;
    await tx
      .update(schema.applications)
      .set({ followUpStatus: 'sending', followUpSendingAt: now, updatedAt: now })
      .where(where);
    await recordAudit(tx, {
      actorType: 'system',
      actorUserId: userId,
      action: 'application.follow_up_sending',
      outcome: 'success',
      targetType: 'application',
      targetId: row.id,
    });
    const language = pieces?.mail.content.language ?? 'fr';
    return {
      kind: 'ready' as const,
      row,
      rules,
      language,
      subject:
        pieces?.mail.content.subject.text ??
        labelsOf(language).formulas.mailSubject(row.offerTitle),
    };
  });

  if (
    prepared.kind === 'skipped' ||
    prepared.kind === 'declined' ||
    prepared.kind === 'rescheduled'
  ) {
    return prepared.kind;
  }
  const t = texts().notifications;
  if (prepared.kind === 'held' || prepared.kind === 'suspended') {
    await notify(deps, userId, {
      title: t.sendHeldTitle,
      body: fill(t.sendHeldBody, { title: prepared.row.offerTitle }),
      url: `/applications/${prepared.row.id}`,
    });
    return prepared.kind;
  }

  const { row, rules, language, subject } = prepared;
  const mail = await mailOf(deps, deps.db, userId);
  try {
    const identity = await withUser(deps.db, userId, (tx) =>
      loadIdentity(tx, deps.keys.identity, userId),
    );
    const name = identity.fullName?.trim() || null;
    let from: OutgoingMail['from'];
    let auth: { accessToken: string } | undefined;
    let ownAddress: string;
    if (mail.transport.kind === 'gmail') {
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
    // A follow-up of a test mail stays a test: the employer never received the first one.
    const test = rules.testMode || row.sentInTestMode;
    const employer = row.sentInTestMode
      ? (row.recipient ?? '')
      : (row.sentTo ?? row.recipient ?? '');
    const to = test ? ownAddress : employer;
    const followUp = buildFollowUp({
      language,
      title: row.offerTitle,
      subject,
      sentAt: row.sentAt!,
      name,
      body: row.followUpBody,
    });
    const sent = await mail.transport.send(
      {
        from,
        to,
        subject: test ? `${texts().mail.testPrefix}${followUp.subject}` : followUp.subject,
        text: test
          ? `${fill(texts().mail.testNotice, { to: employer })}\n\n${followUp.text}`
          : followUp.text,
        messageId: `<${randomUUID()}@${from.address.split('@')[1] ?? 'job4me.invalid'}>`,
        ...(row.messageIdHeader ? { inReplyTo: row.messageIdHeader } : {}),
        ...(row.gmailThreadId && mail.transport.kind === 'gmail'
          ? { threadId: row.gmailThreadId }
          : {}),
      },
      auth,
    );
    await withUser(deps.db, userId, (tx) =>
      move(
        tx,
        row,
        'followed_up',
        'service',
        {
          followedUpAt: now,
          followUpStatus: 'sent',
          followUpTo: to,
          followUpMessageId: sent.messageId,
          followUpSendingAt: null,
          heldAt: null,
          heldReasons: null,
        },
        now,
        { action: 'application.followed_up', metadata: { testMode: test } },
      ),
    );
    await notify(deps, userId, {
      title: t.followUpSentTitle,
      body: fill(t.followUpSentBody, { title: row.offerTitle }),
      url: `/applications/${row.id}`,
    });
    return 'sent';
  } catch (error) {
    const code =
      error instanceof MailboxError || error instanceof MailError ? error.code : 'unexpected';
    deps.logger.warn({ code }, 'follow-up failed');
    const where = and(eq(schema.applications.id, row.id), eq(schema.applications.userId, userId));
    await withUser(deps.db, userId, async (tx) => {
      const sure = surelyNotSent(error);
      await tx
        .update(schema.applications)
        .set(
          sure
            ? { ...held([{ name: 'send_failed', detail: code }]), followUpSendingAt: null }
            : { followUpStatus: 'to_verify', updatedAt: now },
        )
        .where(where);
      await recordAudit(tx, {
        actorType: 'system',
        actorUserId: userId,
        action: sure ? 'application.follow_up_held' : 'application.follow_up_to_verify',
        outcome: 'failure',
        targetType: 'application',
        targetId: row.id,
        metadata: { code },
      });
    });
    return surelyNotSent(error) ? 'held' : 'to_verify';
  }
}

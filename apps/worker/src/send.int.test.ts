import { randomBytes } from 'node:crypto';
import { loadConfig, type Config } from '@job4me/config';
import { documentContentSchema } from '@job4me/contracts';
import {
  adaptLayout,
  buildLetter,
  buildMail,
  buildMasterCv,
  EMPTY_LAYOUT,
} from '@job4me/documents';
import { and, connect, eq, loadCvProfile, schema, withUser } from '@job4me/db';
import { createTestDatabase, type TestDatabase } from '@job4me/db/testing';
import { createLogger } from '@job4me/logger';
import { MailError, type MailTransport, simulatedTransport, unavailableGoogle } from '@job4me/mail';
import { aadFor, deriveKey, encrypt } from '@job4me/security';
import { mailsSentSince, writeRules } from '@job4me/sending';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SendDeps } from './jobs/send';
import { tickFor } from './jobs/sending-tick';
import { sendWeeklySummaries } from './jobs/weekly-summary';
import { purgeRecruiters } from './jobs/purge';

// The sending queue (phase 5 plan, lot 3b; ADR 0024) on a simulated transport: what leaves, to
// whom, with which pieces, and what holds it. No request leaves the process. Fictitious data.

let database: TestDatabase;
let handle: ReturnType<typeof connect>;
let config: Config;
const logger = createLogger({ name: 'test', level: 'silent' });
const identityKey = deriveKey(randomBytes(32), 'identity');
const mailTokenKey = deriveKey(randomBytes(32), 'mail-token');

// Monday 30 November 2026, 10:00 in Brussels: the sending window is open.
const MONDAY = new Date('2026-11-30T09:00:00Z');

beforeAll(async () => {
  database = await createTestDatabase('sending');
  handle = connect(database.appUrl, { max: 3 });
  config = structuredClone(loadConfig());
});

afterAll(async () => {
  await handle?.close();
  await database?.drop();
});

function depsWith(transport: MailTransport, now: Date, notes: string[] = []): SendDeps {
  return {
    db: handle.db,
    config,
    logger,
    keys: { mailToken: mailTokenKey, identity: identityKey },
    mail: { transport, google: unavailableGoogle, client: { status: 'absent' } },
    notify: (_userId, message) => {
      notes.push(message.title);
      return Promise.resolve();
    },
    now: () => now,
  };
}

/** A fictitious candidate, an offer with its address and score, its dossier ready. */
async function candidate(options: { testProfile?: boolean } = {}) {
  const [user] = await handle.db
    .insert(schema.users)
    .values({
      email: `sending-${randomBytes(4).toString('hex')}@example.org`,
      displayName: 'Alex',
      webauthnUserHandle: randomBytes(32),
      ...(options.testProfile ? { role: 'member', isTest: true } : {}),
    })
    .returning();
  const userId = user!.id;
  await withUser(handle.db, userId, async (tx) => {
    await tx.insert(schema.profileIdentities).values({
      userId,
      ciphertext: encrypt(
        identityKey,
        JSON.stringify({
          fullName: 'Alex Exemple',
          email: 'alex.exemple@example.org',
          phone: null,
          commune: 'Schaerbeek',
          drivingLicences: [],
          transport: [],
        }),
        aadFor('profile_identity', 'ciphertext', userId),
      ),
    });
  });
  return { userId, email: user!.email };
}

async function application(
  userId: string,
  options: { status?: 'scheduled' | 'awaiting_approval'; approved?: boolean; score?: number } = {},
) {
  return withUser(handle.db, userId, async (tx) => {
    const [job] = await tx
      .insert(schema.targetJobs)
      .values({ userId, title: 'Comptable', position: 0 })
      .returning();
    const [experience] = await tx
      .insert(schema.experiences)
      .values({
        userId,
        title: 'Comptable',
        employer: 'Exemple SA',
        startMonth: '2021-09',
        current: true,
      })
      .returning();
    await tx.insert(schema.facts).values({
      userId,
      text: 'Encodage de 3 000 factures par an sous Winbooks.',
      experienceId: experience!.id,
    });
    const profile = (await loadCvProfile(tx, userId, job!.id))!;
    const offerInput = { title: 'Comptable (H/F/X)', company: 'Exemple Retail' };
    const adapted = adaptLayout(profile, EMPTY_LAYOUT, offerInput.title);
    const cv = buildMasterCv(profile, adapted.layout, { language: 'fr', template: 'classic' });
    const input = {
      profile,
      practical: { motivations: null, availableFrom: null },
      offer: offerInput,
      cv,
      adapted,
      today: '2026-11-30',
    };
    const [offer] = await tx.insert(schema.offers).values({ userId }).returning();
    await tx.insert(schema.jobOffers).values({
      userId,
      offerId: offer!.id,
      source: 'forem',
      externalId: randomBytes(6).toString('hex'),
      title: offerInput.title,
      company: offerInput.company,
      description: 'Clôtures mensuelles. Envoyez votre CV à jobs@exemple-retail.be.',
    });
    await tx.insert(schema.offerScores).values({
      userId,
      offerId: offer!.id,
      method: 'claude_detailed',
      score: options.score ?? 90,
      confidence: 'normal',
      profileVersion: 'p1',
      offerVersion: 'o1',
    });
    const [dossier] = await tx
      .insert(schema.dossiers)
      .values({
        userId,
        offerId: offer!.id,
        offerTitle: offerInput.title,
        offerCompany: offerInput.company,
        status: 'ready',
        relevance: { facts: 0, skills: 0 },
      })
      .returning();
    for (const [kind, content] of [
      ['cv', cv],
      ['letter', buildLetter(input)],
      ['mail', buildMail(input)],
    ] as const) {
      const [document] = await tx
        .insert(schema.documents)
        .values({ userId, dossierId: dossier!.id, kind, currentVersion: 1 })
        .returning();
      await tx.insert(schema.documentVersions).values({
        userId,
        documentId: document!.id,
        number: 1,
        origin: kind === 'cv' ? 'profile' : 'template',
        content: documentContentSchema.parse(content) as Record<string, unknown>,
      });
    }
    const status = options.status ?? 'scheduled';
    const [row] = await tx
      .insert(schema.applications)
      .values({
        userId,
        offerId: offer!.id,
        dossierId: dossier!.id,
        offerTitle: offerInput.title,
        offerCompany: offerInput.company,
        channel: 'mail',
        status,
        recipient: 'jobs@exemple-retail.be',
        scheduledAt: status === 'scheduled' ? new Date(MONDAY.getTime() - 60_000) : null,
        approvedAt: options.approved === false ? null : new Date(MONDAY.getTime() - 31 * 60_000),
      })
      .returning();
    return { applicationId: row!.id, dossierId: dossier!.id };
  });
}

async function read(userId: string, id: string) {
  return withUser(handle.db, userId, async (tx) => {
    const [row] = await tx
      .select()
      .from(schema.applications)
      .where(and(eq(schema.applications.id, id), eq(schema.applications.userId, userId)));
    const events = await tx
      .select()
      .from(schema.applicationEvents)
      .where(eq(schema.applicationEvents.applicationId, id))
      .orderBy(schema.applicationEvents.createdAt);
    return { row: row!, events: events.map((event) => event.toStatus) };
  });
}

describe('the sending queue', () => {
  it("sends an approved mail once, in test mode, to Mehdi's own address with its pieces", async () => {
    const { userId, email } = await candidate();
    const { applicationId } = await application(userId);
    const transport = simulatedTransport();
    const notes: string[] = [];
    await tickFor(depsWith(transport, MONDAY, notes), userId);

    expect(transport.sent).toHaveLength(1);
    const mail = transport.sent[0]!.mail;
    expect(mail.to).toBe(email);
    expect(mail.subject).toBe('[Test Job4me] Candidature : Comptable (H/F/X)');
    expect(mail.text).toMatch(/^Mode test : ce mail aurait été envoyé à jobs@exemple-retail\.be\./);
    expect(mail.text).toContain('Alex Exemple');
    expect(mail.attachments?.map((piece) => [piece.filename, piece.contentType])).toEqual([
      ['CV - Comptable (H F X).pdf', 'application/pdf'],
      ['Lettre - Comptable (H F X).pdf', 'application/pdf'],
    ]);
    expect(mail.attachments?.[0]?.content.subarray(0, 4).toString()).toBe('%PDF');
    // The address of the profile's identity reaches the CV, never the AI: here, the header.
    expect(transport.sent[0]!.raw.toString()).not.toContain('jobs@exemple-retail.be>');

    const { row, events } = await read(userId, applicationId);
    expect(row).toMatchObject({
      status: 'sent',
      sentTo: email,
      sentInTestMode: true,
      sentVersions: { cv: 1, letter: 1, mail: 1 },
      gmailMessageId: 'simulated-1',
      sendingAt: null,
    });
    expect(events).toEqual(['sending', 'sent']);
    expect(notes).toEqual(['Candidature envoyée']);

    // Once only: the next turn finds nothing due.
    await tickFor(depsWith(transport, new Date(MONDAY.getTime() + 60_000)), userId);
    expect(transport.sent).toHaveLength(1);
    // A test mail reaches nobody else: the quota does not count it.
    expect(
      await withUser(handle.db, userId, (tx) =>
        mailsSentSince(tx, userId, new Date(MONDAY.getTime() - 3_600_000)),
      ),
    ).toBe(0);
  });

  it('never sends a mail for a test profile (ADR 0031): the send is simulated', async () => {
    const { userId } = await candidate({ testProfile: true });
    await withUser(handle.db, userId, (tx) =>
      writeRules(tx, userId, config.settings, { testMode: false }, MONDAY),
    );
    const { applicationId } = await application(userId);
    const server = simulatedTransport();
    await tickFor(depsWith(server, MONDAY), userId);

    // The server's transport (Gmail in production) is never called.
    expect(server.sent).toHaveLength(0);
    const { row, events } = await read(userId, applicationId);
    expect(row.status).toBe('sent');
    expect(events).toEqual(['sending', 'sent']);
    const [audit] = await handle.db
      .select({ metadata: schema.auditLog.metadata })
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, 'application.sent'),
          eq(schema.auditLog.targetId, applicationId),
        ),
      );
    expect(audit?.metadata).toMatchObject({ transport: 'simulated' });
  });

  it('sends to the employer once test mode is off, and counts it', async () => {
    const { userId } = await candidate();
    await withUser(handle.db, userId, (tx) =>
      writeRules(tx, userId, config.settings, { testMode: false }, MONDAY),
    );
    const { applicationId } = await application(userId);
    const transport = simulatedTransport();
    await tickFor(depsWith(transport, MONDAY), userId);
    expect(transport.sent[0]!.mail).toMatchObject({
      to: 'jobs@exemple-retail.be',
      subject: 'Candidature : Comptable (H/F/X)',
    });
    expect((await read(userId, applicationId)).row).toMatchObject({
      sentTo: 'jobs@exemple-retail.be',
      sentInTestMode: false,
    });
    expect(
      await withUser(handle.db, userId, (tx) =>
        mailsSentSince(tx, userId, new Date(MONDAY.getTime() - 3_600_000)),
      ),
    ).toBe(1);
  });

  it('checks every rule again when the mail leaves: a stop or a draft holds it', async () => {
    const { userId } = await candidate();
    const stopped = await application(userId);
    await withUser(handle.db, userId, (tx) =>
      writeRules(tx, userId, config.settings, { stoppedAt: MONDAY }, MONDAY),
    );
    const transport = simulatedTransport();
    const notes: string[] = [];
    await tickFor(depsWith(transport, MONDAY, notes), userId);
    expect(transport.sent).toHaveLength(0);
    expect((await read(userId, stopped.applicationId)).row).toMatchObject({
      status: 'awaiting_approval',
      scheduledAt: null,
      heldReasons: [{ name: 'stopped' }],
    });
    expect(notes).toEqual(['Envoi remis à votre approbation']);

    const { userId: other } = await candidate();
    const draft = await application(other);
    await withUser(handle.db, other, (tx) =>
      tx
        .update(schema.dossiers)
        .set({ status: 'draft' })
        .where(eq(schema.dossiers.id, draft.dossierId)),
    );
    await tickFor(depsWith(transport, MONDAY), other);
    expect(transport.sent).toHaveLength(0);
    expect((await read(other, draft.applicationId)).row.heldReasons).toEqual([
      { name: 'pieces', detail: 'not_ready' },
    ]);
  });

  it('waits for the sending window', async () => {
    const { userId } = await candidate();
    const { applicationId } = await application(userId);
    const transport = simulatedTransport();
    // Saturday 5 December 2026, 11:00 in Brussels.
    await tickFor(depsWith(transport, new Date('2026-12-05T10:00:00Z')), userId);
    expect(transport.sent).toHaveLength(0);
    const { row } = await read(userId, applicationId);
    expect(row.status).toBe('scheduled');
    // Monday 7 December, 08:00 in Brussels.
    expect(row.scheduledAt?.toISOString()).toBe('2026-12-07T07:00:00.000Z');
  });

  it('suspends the queue beyond 3 mails in an hour', async () => {
    const { userId } = await candidate();
    const ids = [];
    for (let index = 0; index < 4; index += 1) ids.push((await application(userId)).applicationId);
    const transport = simulatedTransport();
    const notes: string[] = [];
    await tickFor(depsWith(transport, MONDAY, notes), userId);
    expect(transport.sent).toHaveLength(3);
    const held = await read(userId, ids[3]!);
    expect(held.row).toMatchObject({
      status: 'awaiting_approval',
      heldReasons: [{ name: 'suspended' }],
    });
    const [rules] = await withUser(handle.db, userId, (tx) =>
      tx.select().from(schema.sendRules).where(eq(schema.sendRules.userId, userId)),
    );
    expect(rules?.suspendedAt).not.toBeNull();
    expect(notes).toContain('Envois suspendus');
  });

  it('never sends twice: a mail left « envoi en cours » goes to « à vérifier »', async () => {
    const { userId } = await candidate();
    const crashed = await application(userId);
    // A crash between the call and the record: the mail may have left.
    await withUser(handle.db, userId, (tx) =>
      tx
        .update(schema.applications)
        .set({ status: 'sending', sendingAt: new Date(MONDAY.getTime() - 11 * 60_000) })
        .where(eq(schema.applications.id, crashed.applicationId)),
    );
    const transport = simulatedTransport();
    const notes: string[] = [];
    await tickFor(depsWith(transport, MONDAY, notes), userId);
    const { row, events } = await read(userId, crashed.applicationId);
    expect(row.status).toBe('to_verify');
    expect(events).toEqual(['to_verify']);
    expect(transport.sent).toHaveLength(0);
    expect(notes).toEqual(['Candidature à vérifier']);
  });

  it('holds a mail Gmail surely refused, and « à vérifier » one that may have left', async () => {
    const { userId } = await candidate();
    const refused = await application(userId);
    const refusing: MailTransport = {
      kind: 'simulated',
      send: () => Promise.reject(new MailError('send_failed', 400)),
    };
    await tickFor(depsWith(refusing, MONDAY), userId);
    expect((await read(userId, refused.applicationId)).row).toMatchObject({
      status: 'awaiting_approval',
      heldReasons: [{ name: 'send_failed', detail: 'send_failed' }],
    });

    const lost = await application(userId);
    let calls = 0;
    const timingOut: MailTransport = {
      kind: 'simulated',
      send: () => {
        calls += 1;
        return Promise.reject(new MailError('google_unavailable'));
      },
    };
    await tickFor(depsWith(timingOut, MONDAY), userId);
    await tickFor(depsWith(timingOut, new Date(MONDAY.getTime() + 60_000)), userId);
    expect((await read(userId, lost.applicationId)).row.status).toBe('to_verify');
    expect(calls).toBe(1);
  });

  it('in automatic mode, schedules only what passes every rule', async () => {
    const { userId } = await candidate();
    await withUser(handle.db, userId, (tx) =>
      writeRules(tx, userId, config.settings, { automatic: true }, MONDAY),
    );
    const clear = await application(userId, { status: 'awaiting_approval', approved: false });
    const low = await application(userId, {
      status: 'awaiting_approval',
      approved: false,
      score: 70,
    });
    const transport = simulatedTransport();
    const notes: string[] = [];
    await tickFor(depsWith(transport, MONDAY, notes), userId);
    const scheduled = (await read(userId, clear.applicationId)).row;
    expect(scheduled.status).toBe('scheduled');
    // After the 30 minutes of the cancellation delay.
    expect(scheduled.scheduledAt?.toISOString()).toBe('2026-11-30T09:30:00.000Z');
    expect((await read(userId, low.applicationId)).row).toMatchObject({
      status: 'awaiting_approval',
      heldReasons: [{ name: 'score', detail: '70' }],
    });
    expect(notes).toEqual(['Candidature programmée']);
    expect(transport.sent).toHaveLength(0);
  });
});

/** An application sent by mail on a given day, as the queue leaves it. */
async function sentApplication(
  userId: string,
  sentAt: Date,
  options: { testMode?: boolean; followUp?: 'scheduled' } = {},
) {
  const { applicationId } = await application(userId);
  await withUser(handle.db, userId, (tx) =>
    tx
      .update(schema.applications)
      .set({
        status: 'sent',
        scheduledAt: null,
        sentAt,
        sentTo: options.testMode ? 'alex.exemple@example.org' : 'jobs@exemple-retail.be',
        sentInTestMode: options.testMode ?? false,
        messageIdHeader: '<original@exemple-retail.be>',
        ...(options.followUp
          ? {
              followUpStatus: 'scheduled',
              followUpProposedAt: new Date(MONDAY.getTime() - 3_600_000),
              followUpScheduledAt: new Date(MONDAY.getTime() - 60_000),
            }
          : {}),
      })
      .where(eq(schema.applications.id, applicationId)),
  );
  return applicationId;
}

describe('the follow-up', () => {
  it('is proposed after 7 working days without an answer, once', async () => {
    const { userId } = await candidate();
    // Thursday 19 November: 7 working days later is Monday 30 November.
    const due = await sentApplication(userId, new Date('2026-11-19T09:00:00Z'));
    const early = await sentApplication(userId, new Date('2026-11-25T09:00:00Z'));
    const transport = simulatedTransport();
    const notes: string[] = [];
    await tickFor(depsWith(transport, MONDAY, notes), userId);
    expect((await read(userId, due)).row).toMatchObject({ followUpStatus: 'proposed' });
    expect((await read(userId, early)).row.followUpStatus).toBeNull();
    expect(notes).toEqual(['Relance proposée']);
    await tickFor(depsWith(transport, new Date(MONDAY.getTime() + 60_000), notes), userId);
    expect(notes).toEqual(['Relance proposée']);
    expect(transport.sent).toHaveLength(0);
  });

  it('leaves once, in the same thread, by the same guards', async () => {
    const { userId } = await candidate();
    await withUser(handle.db, userId, (tx) =>
      writeRules(tx, userId, config.settings, { testMode: false }, MONDAY),
    );
    const id = await sentApplication(userId, new Date('2026-11-19T09:00:00Z'), {
      followUp: 'scheduled',
    });
    const transport = simulatedTransport();
    const notes: string[] = [];
    await tickFor(depsWith(transport, MONDAY, notes), userId);
    expect(transport.sent).toHaveLength(1);
    expect(transport.sent[0]!.mail).toMatchObject({
      to: 'jobs@exemple-retail.be',
      subject: 'Re: Candidature : Comptable (H/F/X)',
      inReplyTo: '<original@exemple-retail.be>',
    });
    expect(transport.sent[0]!.mail.text).toContain(
      'au sujet de ma candidature au poste « Comptable (H/F/X) », envoyée le 19 novembre 2026.',
    );
    expect(transport.sent[0]!.mail.attachments ?? []).toEqual([]);
    const { row, events } = await read(userId, id);
    expect(row).toMatchObject({
      status: 'followed_up',
      followUpStatus: 'sent',
      followUpTo: 'jobs@exemple-retail.be',
    });
    expect(events.at(-1)).toBe('followed_up');
    expect(notes).toEqual(['Relance envoyée']);
    await tickFor(depsWith(transport, new Date(MONDAY.getTime() + 60_000)), userId);
    expect(transport.sent).toHaveLength(1);
  });

  it('stays a test for a test mail, and is dropped once an answer came', async () => {
    const { userId, email } = await candidate();
    await withUser(handle.db, userId, (tx) =>
      writeRules(tx, userId, config.settings, { testMode: false }, MONDAY),
    );
    const test = await sentApplication(userId, new Date('2026-11-19T09:00:00Z'), {
      testMode: true,
      followUp: 'scheduled',
    });
    const answered = await sentApplication(userId, new Date('2026-11-19T09:00:00Z'), {
      followUp: 'scheduled',
    });
    await withUser(handle.db, userId, (tx) =>
      tx
        .update(schema.applications)
        .set({ status: 'replied' })
        .where(eq(schema.applications.id, answered)),
    );
    const transport = simulatedTransport();
    await tickFor(depsWith(transport, MONDAY), userId);
    expect(transport.sent).toHaveLength(1);
    expect(transport.sent[0]!.mail.to).toBe(email);
    expect(transport.sent[0]!.mail.subject).toBe(
      '[Test Job4me] Re: Candidature : Comptable (H/F/X)',
    );
    expect((await read(userId, test)).row.followUpStatus).toBe('sent');
    expect((await read(userId, answered)).row).toMatchObject({
      status: 'replied',
      followUpStatus: 'declined',
    });
  });

  it('is held by the stop, back to Mehdi', async () => {
    const { userId } = await candidate();
    const id = await sentApplication(userId, new Date('2026-11-19T09:00:00Z'), {
      followUp: 'scheduled',
    });
    await withUser(handle.db, userId, (tx) =>
      writeRules(tx, userId, config.settings, { stoppedAt: MONDAY }, MONDAY),
    );
    const transport = simulatedTransport();
    await tickFor(depsWith(transport, MONDAY), userId);
    expect(transport.sent).toHaveLength(0);
    expect((await read(userId, id)).row).toMatchObject({
      followUpStatus: 'proposed',
      heldReasons: [{ name: 'stopped' }],
    });
  });
});

describe('the Monday notification', () => {
  it('gives the numbers of the week that ended, nothing else', async () => {
    const { userId } = await candidate();
    // Sent last week, on Thursday 26 November.
    await sentApplication(userId, new Date('2026-11-26T09:00:00Z'));
    const messages: { title: string; body: string }[] = [];
    await sendWeeklySummaries({
      ...depsWith(simulatedTransport(), new Date('2026-11-30T06:41:00Z')),
      notify: (id, message) => {
        if (id === userId) messages.push(message);
        return Promise.resolve();
      },
    });
    expect(messages).toEqual([
      {
        title: 'Votre semaine',
        body: '1 candidature envoyée, 0 réponse, 0 entretien, 0 nouvelle offre à 80 ou plus. 0 action vous attend.',
        url: '/',
      },
    ]);
    expect(JSON.stringify(messages)).not.toContain('Comptable');
  });
});

describe("the recruiters' data", () => {
  it('erases the addresses 12 months after the last change, keeps the rest', async () => {
    const { userId } = await candidate();
    const old = await sentApplication(userId, new Date('2025-10-01T09:00:00Z'));
    const recent = await sentApplication(userId, new Date('2026-11-19T09:00:00Z'));
    await withUser(handle.db, userId, (tx) =>
      tx
        .update(schema.applications)
        .set({ updatedAt: new Date('2025-10-02T09:00:00Z') })
        .where(eq(schema.applications.id, old)),
    );
    await purgeRecruiters(handle.db, config.settings, MONDAY);
    expect((await read(userId, old)).row).toMatchObject({
      recipient: null,
      sentTo: null,
      offerTitle: 'Comptable (H/F/X)',
      status: 'sent',
    });
    expect((await read(userId, recent)).row.recipient).toBe('jobs@exemple-retail.be');
  });
});

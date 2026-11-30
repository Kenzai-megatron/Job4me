import { randomBytes } from 'node:crypto';
import { emailAlertsConnector, Gazetteer } from '@job4me/collect';
import { type Config, loadConfig } from '@job4me/config';
import { connect, eq, readLocalities, schema, withUser } from '@job4me/db';
import { createTestDatabase, type TestDatabase } from '@job4me/db/testing';
import { createLogger } from '@job4me/logger';
import {
  GMAIL_READ_SCOPE,
  GMAIL_SEND_SCOPE,
  type GmailReader,
  type GoogleOAuth,
  type ReadMessage,
  simulatedTransport,
} from '@job4me/mail';
import { aadFor, deriveKey, encrypt } from '@job4me/security';
import { refreshTokenAad } from '@job4me/sending';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { alertsMailbox } from './collect/mailbox';
import { runPass } from './collect/pass';
import { checkReplies } from './jobs/replies';

// The alerts of the alias and the answers in the threads (phase 5 plan, lot 5; ADR 0025), on a
// fake Gmail: what is searched, what is read, what is kept. Fictitious mails and offers only.

let database: TestDatabase;
let handle: ReturnType<typeof connect>;
let config: Config;
let gazetteer: Gazetteer;
const logger = createLogger({ name: 'test', level: 'silent' });
const mailTokenKey = deriveKey(randomBytes(32), 'mail-token');
const identityKey = deriveKey(randomBytes(32), 'identity');
const client = {
  status: 'ready' as const,
  client: { kind: 'web' as const, clientId: 'client-id', clientSecret: 'client-secret' },
};
const google: GoogleOAuth = {
  exchangeCode: () => Promise.reject(new Error('not in these tests')),
  refresh: () => Promise.resolve({ accessToken: 'access-read', expiresInSeconds: 3599 }),
  revoke: () => Promise.resolve(true),
};

beforeAll(async () => {
  database = await createTestDatabase('alerts');
  handle = connect(database.appUrl, { max: 3 });
  config = structuredClone(loadConfig());
  gazetteer = new Gazetteer(await readLocalities(handle.db), config.settings.geo);
});

afterAll(async () => {
  await handle?.close();
  await database?.drop();
});

/** An account with the keyword « comptable » and its mailbox, read access granted or not. */
async function account(read: boolean) {
  const [user] = await handle.db
    .insert(schema.users)
    .values({
      email: `alerts-${randomBytes(4).toString('hex')}@example.org`,
      displayName: 'Alex',
      webauthnUserHandle: randomBytes(32),
    })
    .returning();
  const userId = user!.id;
  await withUser(handle.db, userId, async (tx) => {
    await tx.insert(schema.searchKeywords).values({
      userId,
      keyword: 'comptable',
      priority: true,
      language: 'fr',
      status: 'validated',
    });
    await tx.insert(schema.mailAccounts).values({
      userId,
      provider: 'gmail',
      address: 'alex.exemple@example.org',
      scopes: ['openid', 'email', GMAIL_SEND_SCOPE, ...(read ? [GMAIL_READ_SCOPE] : [])],
      refreshTokenCiphertext: encrypt(mailTokenKey, 'refresh-1', refreshTokenAad(userId)),
      linkedAt: new Date(),
    });
    await tx.insert(schema.profileIdentities).values({
      userId,
      ciphertext: encrypt(
        identityKey,
        JSON.stringify({
          fullName: 'Alex Exemple',
          email: null,
          phone: null,
          commune: null,
          drivingLicences: [],
          transport: [],
        }),
        aadFor('profile_identity', 'ciphertext', userId),
      ),
    });
  });
  return userId;
}

const ALIAS = 'alex.exemple+offres@example.org';
const MESSAGES: Record<string, ReadMessage> = {
  a1: {
    id: 'a1',
    from: 'LinkedIn <jobalerts-noreply@linkedin.com>',
    to: [ALIAS],
    subject: 'Nouvelles offres pour comptable',
    date: new Date('2026-11-30T06:00:00Z'),
    html:
      '<a href="https://www.linkedin.com/comm/jobs/view/4000000001/?trackingId=x">Comptable (H/F/X)</a>' +
      '<a href="https://www.linkedin.com/comm/jobs/view/4000000002/">Développeur Java</a>',
    text: null,
  },
  // Another address of the mailbox: never read, whatever the search found.
  a2: {
    id: 'a2',
    from: 'LinkedIn <jobalerts-noreply@linkedin.com>',
    to: ['alex.exemple@example.org'],
    subject: 'Autre',
    date: new Date('2026-11-30T06:00:00Z'),
    html: '<a href="https://www.linkedin.com/comm/jobs/view/4000000003/">Comptable senior</a>',
    text: null,
  },
  // An unknown sender writing to the alias.
  a3: {
    id: 'a3',
    from: 'Promo <promo@exemple.invalid>',
    to: [ALIAS],
    subject: 'Promo',
    date: new Date('2026-11-30T06:00:00Z'),
    html: '<a href="https://exemple.invalid/jobs/view/1">Comptable chez nous</a>',
    text: null,
  },
};

function fakeReader(threads: Record<string, { from: string; date: Date }[]> = {}) {
  const queries: string[] = [];
  const read: string[] = [];
  const reader: GmailReader = {
    list: (_token, query) => {
      queries.push(query);
      return Promise.resolve(Object.keys(MESSAGES));
    },
    message: (_token, id) => {
      read.push(id);
      return Promise.resolve(MESSAGES[id]!);
    },
    thread: (_token, id) => {
      read.push(id);
      return Promise.resolve(threads[id] ?? []);
    },
  };
  return { reader, queries, read };
}

async function passFor(userId: string, reader: GmailReader) {
  const [row] = await withUser(handle.db, userId, (tx) =>
    tx
      .insert(schema.collectionPasses)
      .values({ userId, trigger: 'manual', sources: ['email_alerts'] })
      .returning({ id: schema.collectionPasses.id }),
  );
  return runPass(
    {
      db: handle.db,
      settings: config.settings,
      logger,
      connectors: [emailAlertsConnector],
      secrets: {},
      gazetteer,
      mailboxFor: alertsMailbox({
        db: handle.db,
        settings: config.settings,
        keys: { mailToken: mailTokenKey },
        mail: { google, client, reader },
      }),
    },
    { userId, passId: row!.id },
  );
}

describe('the e-mail alerts', () => {
  it('reads only the alias, from the known senders, and keeps the offers of the alerts', async () => {
    const userId = await account(true);
    const { reader, queries } = fakeReader();
    const [outcome] = await passFor(userId, reader);
    expect(queries).toEqual([
      `to:${ALIAS} from:(linkedin.com OR indeed.com OR jobat.be OR stepstone.be OR glassdoor.be OR glassdoor.com OR monster.be OR monster.com) newer_than:3d -in:chats -in:spam`,
    ]);
    // Two links read in the one alert of the alias, both new; the other mails were not read.
    expect(outcome).toMatchObject({
      source: 'email_alerts',
      status: 'succeeded',
      readCount: 2,
      keptCount: 2,
      newCount: 2,
    });
    const postings = await withUser(handle.db, userId, (tx) =>
      tx.select().from(schema.jobOffers).where(eq(schema.jobOffers.userId, userId)),
    );
    expect(
      postings
        .map((posting) => [posting.source, posting.title, posting.url])
        .sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
    ).toEqual([
      ['email_alerts', 'Comptable (H/F/X)', 'https://www.linkedin.com/jobs/view/4000000001'],
      ['email_alerts', 'Développeur Java', 'https://www.linkedin.com/jobs/view/4000000002'],
    ]);
  });

  it('is skipped, not silent, while the reading is not granted', async () => {
    const userId = await account(false);
    const { reader, read } = fakeReader();
    const [outcome] = await passFor(userId, reader);
    expect(outcome).toMatchObject({ status: 'skipped', skipReason: 'no_mailbox' });
    expect(read).toEqual([]);
  });
});

describe('the answers in the threads', () => {
  it('proposes « réponse reçue » for a message from someone else, never sets it', async () => {
    const userId = await account(true);
    const sentAt = new Date('2026-11-20T09:00:00Z');
    const insert = (threadId: string, testMode = false) =>
      withUser(handle.db, userId, async (tx) => {
        const [row] = await tx
          .insert(schema.applications)
          .values({
            userId,
            offerTitle: `Comptable ${threadId}`,
            offerCompany: 'Exemple Retail',
            channel: 'mail',
            status: 'sent',
            recipient: 'jobs@exemple-retail.be',
            sentAt,
            sentTo: 'jobs@exemple-retail.be',
            sentInTestMode: testMode,
            gmailThreadId: threadId,
          })
          .returning();
        return row!.id;
      });
    const answered = await insert('t-answered');
    const quiet = await insert('t-quiet');
    const test = await insert('t-test', true);
    const { reader, read } = fakeReader({
      't-answered': [
        { from: 'Alex <alex.exemple@example.org>', date: sentAt },
        { from: 'RH Exemple <rh@exemple-retail.be>', date: new Date('2026-11-24T10:00:00Z') },
      ],
      't-quiet': [{ from: 'Alex <alex.exemple@example.org>', date: sentAt }],
    });
    const notes: string[] = [];
    await checkReplies({
      db: handle.db,
      config,
      logger,
      keys: { mailToken: mailTokenKey, identity: identityKey },
      mail: { transport: simulatedTransport(), google, client },
      reader,
      notify: (id, message) => {
        if (id === userId) notes.push(message.title);
        return Promise.resolve();
      },
      now: () => new Date('2026-11-30T09:00:00Z'),
    });
    const rows = await withUser(handle.db, userId, (tx) =>
      tx.select().from(schema.applications).where(eq(schema.applications.userId, userId)),
    );
    const of = (id: string) => rows.find((row) => row.id === id)!;
    expect(of(answered)).toMatchObject({ status: 'sent' });
    expect(of(answered).replyDetectedAt?.toISOString()).toBe('2026-11-24T10:00:00.000Z');
    expect(of(quiet).replyDetectedAt).toBeNull();
    expect(of(test).replyDetectedAt).toBeNull();
    expect(read).not.toContain('t-test');
    expect(notes).toEqual(['Réponse reçue ?']);
  });
});

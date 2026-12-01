import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { and, eq, getTableColumns, getTableName, schema, sql, withUser } from '@job4me/db';
import { storagePath } from '@job4me/imports';
import { encrypt, randomToken } from '@job4me/security';
import { refreshTokenAad } from '@job4me/sending';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CliError } from './cli/commands';
import { confirmed, deleteAccount, deletionPlan } from './cli/delete';
import { EXCLUDED, EXPORTED } from './modules/account/export';
import { createTestApp } from './testing/app';
import { signedInBrowser } from './testing/session';

// The account's own data (phase 7 plan, section 6; ADR 0029): the export, an allowlist without a
// secret, after a fresh check; and the deletion by a command on the home machine.

let ctx: Awaited<ReturnType<typeof createTestApp>>;
let now: Date | null = null;

beforeAll(async () => {
  ctx = await createTestApp({ now: () => now ?? new Date() });
});

afterAll(async () => {
  await ctx?.close();
});

const identity = {
  fullName: 'Exemple Personne',
  email: 'exemple.personne@example.org',
  phone: '+32 470 00 00 00',
  commune: 'Ixelles',
  drivingLicences: ['B'],
  transport: [],
};

/** An account with a little of everything, and secrets that must never leave. */
async function filled(label: string) {
  const signed = await signedInBrowser(ctx, label);
  const { browser, userId } = signed;
  expect((await browser.send('PUT', '/api/profile/identity', identity)).statusCode).toBe(200);
  const token = `refresh-${randomToken(16)}`;
  await withUser(ctx.deps.db, userId, async (tx) => {
    await tx.insert(schema.searchKeywords).values({ userId, keyword: 'Comptable', language: 'fr' });
    const [experience] = await tx
      .insert(schema.experiences)
      .values({ userId, title: 'Aide-comptable', employer: 'Exemple SA', startMonth: '2020-01' })
      .returning();
    await tx.insert(schema.facts).values({
      userId,
      experienceId: experience!.id,
      text: 'Clôtures mensuelles',
      origin: 'manual',
    });
    const [application] = await tx
      .insert(schema.applications)
      .values({
        userId,
        offerTitle: 'Comptable (H/F/X)',
        offerCompany: 'Exemple Retail',
        channel: 'mail',
        status: 'ready',
        gmailThreadId: 'thread-secret-id',
      })
      .returning();
    await tx.insert(schema.applicationEvents).values({
      userId,
      applicationId: application!.id,
      fromStatus: null,
      toStatus: 'ready',
      actor: 'user',
    });
    await tx.insert(schema.coachMessages).values({
      userId,
      author: 'user',
      text: 'Comment préparer mon entretien ?',
      status: 'done',
    });
    await tx.insert(schema.mailAccounts).values({
      userId,
      provider: 'gmail',
      address: 'exemple.personne@example.org',
      scopes: ['https://www.googleapis.com/auth/gmail.send'],
      refreshTokenCiphertext: encrypt(ctx.deps.keys.mailToken, token, refreshTokenAad(userId)),
      keyVersion: 1,
      linkedAt: new Date(),
    });
    await tx.insert(schema.pushSubscriptions).values({
      userId,
      endpoint: `https://push.example.org/${randomToken(16)}`,
      p256dh: 'p256dh-secret',
      auth: 'auth-secret',
    });
  });
  return { ...signed, token };
}

describe('the export of the data', () => {
  it('writes the account, identity included, never a secret, nor anything of another account', async () => {
    const mine = await filled('export-mine');
    const theirs = await filled('export-theirs');
    await withUser(ctx.deps.db, theirs.userId, (tx) =>
      tx
        .insert(schema.searchKeywords)
        .values({ userId: theirs.userId, keyword: 'Clé de quelqu’un d’autre', language: 'fr' }),
    );
    const response = await mine.browser.post('/api/account/export');
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-disposition']).toMatch(
      /^attachment; filename="job4me-export-\d{4}-\d{2}-\d{2}\.json"$/,
    );
    expect(response.headers['cache-control']).toBe('no-store');
    const file = response.json<Record<string, unknown>>();
    expect(file).toMatchObject({
      format: 'job4me-export',
      version: 1,
      account: { email: expect.stringContaining('export-mine') as string },
      identity,
      keywords: [expect.objectContaining({ keyword: 'Comptable', language: 'fr' })],
      experiences: [expect.objectContaining({ title: 'Aide-comptable' })],
      facts: [expect.objectContaining({ text: 'Clôtures mensuelles' })],
      applications: [expect.objectContaining({ offerTitle: 'Comptable (H/F/X)' })],
      applicationEvents: [expect.objectContaining({ toStatus: 'ready' })],
      coachMessages: [expect.objectContaining({ text: 'Comment préparer mon entretien ?' })],
    });

    // No secret, nothing that opens an access, nothing of another account.
    const text = response.body;
    const [user] = await ctx.deps.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, mine.userId));
    const secrets = await withUser(ctx.deps.db, mine.userId, async (tx) => ({
      passkeys: await tx
        .select()
        .from(schema.passkeys)
        .where(eq(schema.passkeys.userId, mine.userId)),
      sessions: await tx
        .select()
        .from(schema.sessions)
        .where(eq(schema.sessions.userId, mine.userId)),
      pushes: await tx
        .select()
        .from(schema.pushSubscriptions)
        .where(eq(schema.pushSubscriptions.userId, mine.userId)),
    }));
    for (const value of [
      user!.passwordHash,
      mine.token,
      'thread-secret-id',
      'p256dh-secret',
      'auth-secret',
      'Clé de quelqu’un d’autre',
      theirs.userId,
      ...secrets.passkeys.map((key) => key.credentialId),
      ...secrets.sessions.map((session) => session.tokenHash),
      ...secrets.pushes.map((push) => push.endpoint),
    ]) {
      expect(value).toBeTruthy();
      expect(text).not.toContain(value);
    }
    for (const word of ['passwordHash', 'refreshToken', 'tokenHash', 'secret', 'webauthn']) {
      expect(text).not.toContain(word);
    }

    // Noted in the audit log, without any content.
    const audit = await ctx.deps.db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.actorUserId, mine.userId),
          eq(schema.auditLog.action, 'account.exported'),
        ),
      );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.metadata).toEqual({});
  });

  it('needs a fresh check, and once a minute at most', async () => {
    const { browser } = await signedInBrowser(ctx, 'export-limits');
    now = new Date(
      Date.now() + (ctx.deps.config.settings.auth.session.reauthWindowMinutes + 1) * 60_000,
    );
    try {
      const stale = await browser.post('/api/account/export');
      expect(stale.statusCode).toBe(403);
      expect(stale.json()).toMatchObject({ error: 'reauth_required' });
    } finally {
      now = null;
    }
    expect((await browser.post('/api/account/export')).statusCode).toBe(200);
    expect((await browser.post('/api/account/export')).statusCode).toBe(429);
    expect((await ctx.app.inject({ method: 'POST', url: '/api/account/export' })).statusCode).toBe(
      403,
    );
  });

  it('names every table of an account: exported column by column, or left out with a reason', async () => {
    const { rows } = await ctx.deps.db.execute<{ table_name: string }>(sql`
      select distinct c.table_name
      from information_schema.columns c
      join information_schema.tables t
        on t.table_schema = c.table_schema and t.table_name = c.table_name
      where c.table_schema = 'public' and t.table_type = 'BASE TABLE'
        and (c.column_name = 'user_id' or c.table_name = 'user')
      order by 1`);
    const exported = new Map(
      Object.values(EXPORTED).map((part) => [getTableName(part.table), part]),
    );
    for (const { table_name: name } of rows) {
      expect(
        exported.has(name) || name in EXCLUDED,
        `${name} is neither exported nor excluded`,
      ).toBe(true);
    }
    for (const [name, part] of exported) {
      expect(name in EXCLUDED, `${name} is both exported and excluded`).toBe(false);
      const columns = Object.keys(getTableColumns(part.table)).sort();
      expect([...part.columns, ...part.omitted].sort(), `the columns of ${name}`).toEqual(columns);
    }
  });
});

describe('the deletion of the account', () => {
  it('asks for the address again, revokes Gmail, removes the files and the rows, keeps the audit', async () => {
    const mine = await filled('delete-mine');
    const theirs = await filled('delete-theirs');
    const key = randomToken(32);
    const path = storagePath(ctx.deps.imports.filesDir, key);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, 'cv');
    await withUser(ctx.deps.db, mine.userId, (tx) =>
      tx.insert(schema.uploads).values({
        userId: mine.userId,
        kind: 'cv_pdf',
        sizeBytes: 2,
        sha256: '0'.repeat(64),
        storageKey: key,
      }),
    );
    const [user] = await ctx.deps.db
      .select()
      .from(schema.users)
      .where(eq(schema.users.id, mine.userId));

    const plan = await deletionPlan(ctx.deps.db, user!.email.toUpperCase());
    expect(plan).toMatchObject({ userId: mine.userId, email: user!.email, mailbox: true });
    expect(plan.counts).toEqual(
      expect.arrayContaining([
        { label: 'expériences', value: 1 },
        { label: 'candidatures', value: 1 },
        { label: 'fichiers téléversés', value: 1 },
      ]),
    );
    await expect(deletionPlan(ctx.deps.db, 'nobody@example.org')).rejects.toBeInstanceOf(CliError);

    const revoked: string[] = [];
    const deps = {
      db: ctx.deps.db,
      keys: ctx.deps.keys,
      google: {
        revoke: (token: string) => {
          revoked.push(token);
          return Promise.resolve(true);
        },
      },
      filesDir: ctx.deps.imports.filesDir,
    };
    // Anything but the address typed again exactly deletes nothing.
    expect(confirmed(plan, ` ${user!.email} `)).toBe(true);
    for (const typed of ['', 'oui', user!.email.toUpperCase(), `${user!.email}x`]) {
      await expect(deleteAccount(deps, plan, typed)).rejects.toBeInstanceOf(CliError);
    }
    expect(revoked).toEqual([]);
    expect(existsSync(path)).toBe(true);

    const result = await deleteAccount(deps, plan, user!.email);
    expect(result).toEqual({ revoked: true, files: 1 });
    expect(revoked).toEqual([mine.token]);
    expect(existsSync(path)).toBe(false);
    expect(
      await ctx.deps.db.select().from(schema.users).where(eq(schema.users.id, mine.userId)),
    ).toEqual([]);
    // Every row of the account went with it, append-only tables included.
    for (const table of [
      schema.searchKeywords,
      schema.applications,
      schema.applicationEvents,
      schema.coachMessages,
      schema.mailAccounts,
      schema.pushSubscriptions,
      schema.sessions,
      schema.passkeys,
    ] as const) {
      const rows = await withUser(ctx.deps.db, mine.userId, (tx) =>
        tx
          .select()
          .from(table as typeof schema.searchKeywords)
          .where(eq((table as typeof schema.searchKeywords).userId, mine.userId)),
      );
      expect(rows, getTableName(table)).toEqual([]);
    }
    // The other account is untouched.
    const kept = await withUser(ctx.deps.db, theirs.userId, (tx) =>
      tx
        .select()
        .from(schema.searchKeywords)
        .where(eq(schema.searchKeywords.userId, theirs.userId)),
    );
    expect(kept).toHaveLength(1);
    // The audit log keeps its lines and gains one, without the address.
    const audit = await ctx.deps.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.actorUserId, mine.userId));
    expect(audit.map((entry) => entry.action)).toContain('account.deleted');
    expect(JSON.stringify(audit)).not.toContain(user!.email);
  });
});

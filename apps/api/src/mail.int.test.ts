import { createHash } from 'node:crypto';
import type { MailStatus, MailTestResult } from '@job4me/contracts';
import { eq, schema, withUser } from '@job4me/db';
import {
  GMAIL_READ_SCOPE,
  GMAIL_SEND_SCOPE,
  type GoogleOAuth,
  LINK_SCOPES,
  MailError,
  type MailTransport,
  type OutgoingMail,
  type TokenGrant,
} from '@job4me/mail';
import { aadFor, decrypt } from '@job4me/security';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COMMAND_REDIRECT_URI, mailConnect } from './cli/mail-connect';
import { mailOf } from './modules/mail/account';
import { createTestApp } from './testing/app';
import { signedInBrowser } from './testing/session';

// The mailbox and its link with Google (phase 5 plan, lot 2; ADR 0023). Google is a fake here:
// no request leaves for Google in tests, which the spy on fetch checks. Fictitious data only.

let ctx: Awaited<ReturnType<typeof createTestApp>>;
// The test's clock starts from the real one: enrollment links are issued at the real time.
let now = new Date();
const advance = (ms: number) => {
  now = new Date(now.getTime() + ms);
};

const calls = {
  exchange: [] as Parameters<GoogleOAuth['exchangeCode']>[0][],
  refresh: [] as string[],
  revoke: [] as string[],
};
let grant: TokenGrant;
let refreshError: MailError | null = null;
let revokeAnswer = true;
const google: GoogleOAuth = {
  exchangeCode: (input) => {
    calls.exchange.push(input);
    return Promise.resolve(grant);
  },
  refresh: ({ refreshToken }) => {
    calls.refresh.push(refreshToken);
    return refreshError
      ? Promise.reject(refreshError)
      : Promise.resolve({ accessToken: 'access-2', expiresInSeconds: 3599 });
  },
  revoke: (token) => {
    calls.revoke.push(token);
    return Promise.resolve(revokeAnswer);
  },
};

let transportKind: 'gmail' | 'simulated' = 'simulated';
const sent: { mail: OutgoingMail; auth: { accessToken: string } | undefined }[] = [];
const transport: MailTransport = {
  get kind() {
    return transportKind;
  },
  send: (mail, auth) => {
    sent.push({ mail, auth });
    return Promise.resolve({ messageId: `m-${sent.length}`, threadId: null });
  },
};

const fetchSpy = vi.spyOn(globalThis, 'fetch');

beforeAll(async () => {
  ctx = await createTestApp({
    now: () => now,
    mail: {
      transport,
      google,
      client: {
        status: 'ready',
        client: { kind: 'web', clientId: 'client-id', clientSecret: 'client-secret' },
      },
    },
  });
});

beforeEach(() => {
  now = new Date();
});

afterAll(async () => {
  // No request ever reached Google (threat model, phase 5 plan, row 6).
  expect(
    fetchSpy.mock.calls.filter(([url]) =>
      /google/.test(String(url instanceof Request ? url.url : url)),
    ),
  ).toEqual([]);
  fetchSpy.mockRestore();
  await ctx?.close();
});

function freshGrant(refreshToken: string): TokenGrant {
  return {
    accessToken: 'access-1',
    refreshToken,
    scopes: [...LINK_SCOPES],
    email: 'mehdi@example.org',
  };
}

/** Google's return, as the browser brings it: no session cookie (strict mode). */
async function googleReturns(query: Record<string, string>) {
  const response = await ctx.app.inject({
    method: 'GET',
    url: `/api/mail/oauth/callback?${new URLSearchParams(query).toString()}`,
  });
  expect(response.statusCode).toBe(303);
  return new URL(String(response.headers.location)).searchParams.get('link');
}

type Browser = Awaited<ReturnType<typeof signedInBrowser>>['browser'];

async function startLink(browser: Browser) {
  const started = await browser.post('/api/mail-account/link', {});
  expect(started.statusCode).toBe(200);
  return new URL(started.json<{ url: string }>().url);
}

async function auditActions(userId: string) {
  const rows = await ctx.deps.db
    .select({ action: schema.auditLog.action })
    .from(schema.auditLog)
    .where(eq(schema.auditLog.actorUserId, userId));
  return rows.map((row) => row.action);
}

describe('the link with Google', () => {
  it('links from Settings, with PKCE and a state used once, the token unreadable here', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'mail-link');
    const before = (await browser.get('/api/mail-account')).json<MailStatus>();
    expect(before).toMatchObject({ transport: 'simulated', linking: 'web', account: null });
    expect(before.testAddress).toMatch(/^mail-link-.*@example\.org$/);

    const url = await startLink(browser);
    expect(url.origin).toBe('https://accounts.google.com');
    expect(url.searchParams.get('redirect_uri')).toBe(`${ctx.origin}/api/mail/oauth/callback`);
    expect(url.searchParams.get('scope')).toBe(`openid email ${GMAIL_SEND_SCOPE}`);
    const state = url.searchParams.get('state') ?? '';
    grant = freshGrant('refresh-1');
    expect(await googleReturns({ state, code: 'code-1', scope: GMAIL_SEND_SCOPE })).toBe('done');
    // The verifier sent with the code is the one of the challenge Google received.
    const exchange = calls.exchange.at(-1);
    expect(
      createHash('sha256')
        .update(exchange?.codeVerifier ?? '')
        .digest('base64url'),
    ).toBe(url.searchParams.get('code_challenge'));
    expect(exchange).toMatchObject({
      code: 'code-1',
      redirectUri: `${ctx.origin}/api/mail/oauth/callback`,
    });

    const after = (await browser.get('/api/mail-account')).json<MailStatus>();
    expect(after.account).toMatchObject({
      address: 'mehdi@example.org',
      scopes: [...LINK_SCOPES],
      lastUsedAt: null,
      valid: true,
    });
    // In the database, the refresh token is ciphertext bound to the account.
    const [row] = await withUser(ctx.deps.db, userId, (tx) =>
      tx.select().from(schema.mailAccounts).where(eq(schema.mailAccounts.userId, userId)),
    );
    expect(row?.refreshTokenCiphertext.includes(Buffer.from('refresh-1'))).toBe(false);
    expect(
      decrypt(
        ctx.deps.keys.mailToken,
        row!.refreshTokenCiphertext,
        aadFor('mail_account', 'refresh_token_ciphertext', userId),
      ).toString('utf8'),
    ).toBe('refresh-1');

    // The same return again: the state served once.
    const exchanges = calls.exchange.length;
    expect(await googleReturns({ state, code: 'code-1' })).toBe('refused');
    expect(calls.exchange).toHaveLength(exchanges);
    // A state already used names no account: its refusal is the system's, not Mehdi's.
    expect(await auditActions(userId)).toEqual(
      expect.arrayContaining(['mail.link_started', 'mail.linked']),
    );
  });

  it('refuses a missing, unknown, expired or cancelled state, and keeps nothing', async () => {
    const { browser } = await signedInBrowser(ctx, 'mail-state');
    const exchanges = calls.exchange.length;
    expect(await googleReturns({ code: 'code-1' })).toBe('refused');
    expect(await googleReturns({ state: 'made-up', code: 'code-1' })).toBe('refused');

    const first = (await startLink(browser)).searchParams.get('state') ?? '';
    const second = (await startLink(browser)).searchParams.get('state') ?? '';
    // A new link cancels the earlier one.
    expect(await googleReturns({ state: first, code: 'code-1' })).toBe('refused');
    expect(await googleReturns({ state: second, error: 'access_denied' })).toBe('cancelled');
    expect(await googleReturns({ state: second, code: 'code-1' })).toBe('refused');

    const late = (await startLink(browser)).searchParams.get('state') ?? '';
    advance(ctx.deps.config.settings.mail.gmail.linkStateTtlMs + 1000);
    expect(await googleReturns({ state: late, code: 'code-1' })).toBe('expired');

    expect(calls.exchange).toHaveLength(exchanges);
    expect((await browser.get('/api/mail-account')).json<MailStatus>().account).toBeNull();
  });

  it('revokes a grant without the send scope or a verified address', async () => {
    const { browser } = await signedInBrowser(ctx, 'mail-grant');
    grant = { ...freshGrant('refresh-scope'), scopes: ['openid', 'email'] };
    let state = (await startLink(browser)).searchParams.get('state') ?? '';
    expect(await googleReturns({ state, code: 'code-2' })).toBe('missing_scope');
    expect(calls.revoke.at(-1)).toBe('refresh-scope');

    grant = { ...freshGrant('refresh-unverified'), email: null };
    state = (await startLink(browser)).searchParams.get('state') ?? '';
    expect(await googleReturns({ state, code: 'code-3' })).toBe('unverified');
    expect(calls.revoke.at(-1)).toBe('refresh-unverified');
    expect((await browser.get('/api/mail-account')).json<MailStatus>().account).toBeNull();
  });

  it('asks for a fresh identity check before linking', async () => {
    const { browser } = await signedInBrowser(ctx, 'mail-reauth');
    advance((ctx.deps.config.settings.auth.session.reauthWindowMinutes + 1) * 60_000);
    const denied = await browser.post('/api/mail-account/link', {});
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toMatchObject({ error: 'reauth_required' });
  });

  it('replaces the mailbox on a second link, the earlier token revoked', async () => {
    const { browser } = await signedInBrowser(ctx, 'mail-relink');
    grant = freshGrant('refresh-old');
    let state = (await startLink(browser)).searchParams.get('state') ?? '';
    expect(await googleReturns({ state, code: 'code-4' })).toBe('done');
    grant = freshGrant('refresh-new');
    state = (await startLink(browser)).searchParams.get('state') ?? '';
    expect(await googleReturns({ state, code: 'code-5' })).toBe('done');
    expect(calls.revoke.at(-1)).toBe('refresh-old');
  });
});

describe('the test mail and the disconnection', () => {
  it('sends the test to the account address when no mailbox is linked, outside production', async () => {
    transportKind = 'simulated';
    const { browser } = await signedInBrowser(ctx, 'mail-test');
    const result = await browser.post('/api/mail-account/test', {});
    expect(result.statusCode).toBe(200);
    const { to } = result.json<MailTestResult>();
    expect(to).toMatch(/^mail-test-.*@example\.org$/);
    expect(sent.at(-1)?.mail).toMatchObject({
      to,
      from: { name: 'Job4me', address: 'job4me@example.invalid' },
      subject: 'Job4me : mail de test',
    });
    expect(sent.at(-1)?.auth).toBeUndefined();
  });

  it('sends from the linked Gmail mailbox to itself, with an access token asked now', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'mail-gmail');
    transportKind = 'gmail';
    expect((await browser.post('/api/mail-account/test', {})).json()).toMatchObject({
      error: 'mail_not_linked',
    });
    grant = freshGrant('refresh-gmail');
    const state = (await startLink(browser)).searchParams.get('state') ?? '';
    expect(await googleReturns({ state, code: 'code-6' })).toBe('done');

    const result = (await browser.post('/api/mail-account/test', {})).json<MailTestResult>();
    expect(result).toEqual({ to: 'mehdi@example.org', transport: 'gmail' });
    expect(calls.refresh.at(-1)).toBe('refresh-gmail');
    expect(sent.at(-1)).toMatchObject({
      mail: { from: { name: 'mail-gmail', address: 'mehdi@example.org' }, to: 'mehdi@example.org' },
      auth: { accessToken: 'access-2' },
    });
    const status = (await browser.get('/api/mail-account')).json<MailStatus>();
    expect(status.account?.lastUsedAt).not.toBeNull();
    expect(status.testAddress).toBe('mehdi@example.org');

    // Revoked from the Google account: the link says so, and nothing more is sent.
    refreshError = new MailError('link_invalid', 400);
    const refused = await browser.post('/api/mail-account/test', {});
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ error: 'mail_link_invalid' });
    refreshError = null;
    const invalid = (await browser.get('/api/mail-account')).json<MailStatus>();
    expect(invalid).toMatchObject({ account: { valid: false }, testAddress: null });
    expect(await auditActions(userId)).toEqual(
      expect.arrayContaining(['mail.test_sent', 'mail.link_invalidated']),
    );
    transportKind = 'simulated';
  });

  it('disconnects: revoked at Google, then erased, even when Google is away', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'mail-unlink');
    grant = freshGrant('refresh-unlink');
    let state = (await startLink(browser)).searchParams.get('state') ?? '';
    expect(await googleReturns({ state, code: 'code-7' })).toBe('done');
    const removed = await browser.send('DELETE', '/api/mail-account');
    expect(removed.json()).toEqual({ revoked: true });
    expect(calls.revoke.at(-1)).toBe('refresh-unlink');
    expect((await browser.get('/api/mail-account')).json<MailStatus>().account).toBeNull();
    expect((await browser.send('DELETE', '/api/mail-account')).statusCode).toBe(404);

    grant = freshGrant('refresh-offline');
    state = (await startLink(browser)).searchParams.get('state') ?? '';
    expect(await googleReturns({ state, code: 'code-8' })).toBe('done');
    revokeAnswer = false;
    expect((await browser.send('DELETE', '/api/mail-account')).json()).toEqual({ revoked: false });
    revokeAnswer = true;
    expect((await browser.get('/api/mail-account')).json<MailStatus>().account).toBeNull();
    expect(await auditActions(userId)).toContain('mail.unlinked');
  });

  it('keeps each mailbox to its account', async () => {
    const alice = await signedInBrowser(ctx, 'mail-alice');
    grant = freshGrant('refresh-alice');
    const state = (await startLink(alice.browser)).searchParams.get('state') ?? '';
    expect(await googleReturns({ state, code: 'code-9' })).toBe('done');
    const bob = await signedInBrowser(ctx, 'mail-bob');
    expect((await bob.browser.get('/api/mail-account')).json<MailStatus>().account).toBeNull();
    expect((await bob.browser.send('DELETE', '/api/mail-account')).statusCode).toBe(404);
    const seen = await withUser(ctx.deps.db, bob.userId, (tx) =>
      tx.select().from(schema.mailAccounts),
    );
    expect(seen).toEqual([]);
    expect(
      (await alice.browser.get('/api/mail-account')).json<MailStatus>().account,
    ).not.toBeNull();
  });

  it('says how the mailbox gets linked on this server', async () => {
    const { browser } = await signedInBrowser(ctx, 'mail-linking');
    const mail = mailOf(ctx.deps);
    const client = mail.client;
    mail.client = {
      status: 'ready',
      client: { kind: 'installed', clientId: 'desktop', clientSecret: 'secret' },
    };
    expect((await browser.get('/api/mail-account')).json<MailStatus>().linking).toBe('command');
    expect((await browser.post('/api/mail-account/link', {})).json()).toMatchObject({
      error: 'mail_link_unavailable',
    });
    mail.client = { status: 'absent' };
    expect((await browser.get('/api/mail-account')).json<MailStatus>().linking).toBe(
      'unconfigured',
    );
    mail.client = { status: 'invalid' };
    expect((await browser.get('/api/mail-account')).json<MailStatus>().linking).toBe(
      'invalid_client',
    );
    mail.client = client;
  });
});

describe('the mail:connect command', () => {
  const desktop = {
    status: 'ready' as const,
    client: { kind: 'installed' as const, clientId: 'desktop-id', clientSecret: 'desktop-secret' },
  };

  /** Runs the command for a new account; `answer` builds the pasted address from Google's page. */
  async function connect(
    answer: (url: URL) => string,
    options: {
      client?: typeof desktop | { status: 'absent' } | { status: 'invalid' };
      late?: boolean;
    } = {},
  ) {
    // Back to the real time, which enrollment links follow, after a late answer.
    now = new Date();
    const { browser, userId } = await signedInBrowser(ctx, 'mail-command');
    const [user] = await ctx.deps.db
      .select({ email: schema.users.email })
      .from(schema.users)
      .where(eq(schema.users.id, userId));
    const printed: string[] = [];
    const run = mailConnect({
      db: ctx.deps.db,
      keys: ctx.deps.keys,
      google,
      client: options.client ?? desktop,
      email: user!.email.toUpperCase(),
      ttlMs: ctx.deps.config.settings.mail.gmail.linkStateTtlMs,
      ask: () => {
        const url = new URL(/https:\/\/accounts\.google\.com\S+/.exec(printed.join('\n'))![0]);
        if (options.late) advance(ctx.deps.config.settings.mail.gmail.linkStateTtlMs + 1000);
        return Promise.resolve(answer(url));
      },
      print: (line) => printed.push(line),
      now: () => now,
    });
    return { run, browser, userId };
  }

  const returned = (url: URL, extra: Record<string, string> = {}) =>
    `${COMMAND_REDIRECT_URI}?${new URLSearchParams({
      state: url.searchParams.get('state') ?? '',
      code: 'code-cli',
      ...extra,
    }).toString()}`;

  it('links the mailbox from the address pasted back, with PKCE', async () => {
    grant = freshGrant('refresh-cli');
    let challenge = '';
    const { run, browser, userId } = await connect((url) => {
      expect(url.searchParams.get('redirect_uri')).toBe(COMMAND_REDIRECT_URI);
      challenge = url.searchParams.get('code_challenge') ?? '';
      return returned(url);
    });
    expect(await run).toBe('mehdi@example.org');
    const exchange = calls.exchange.at(-1);
    expect(
      createHash('sha256')
        .update(exchange?.codeVerifier ?? '')
        .digest('base64url'),
    ).toBe(challenge);
    expect((await browser.get('/api/mail-account')).json<MailStatus>().account).toMatchObject({
      address: 'mehdi@example.org',
      valid: true,
    });
    expect(await auditActions(userId)).toContain('mail.linked');
  });

  it('refuses another state, a late answer, a refusal and a web client', async () => {
    const exchanges = calls.exchange.length;
    await expect((await connect((url) => returned(url, { state: 'another' }))).run).rejects.toThrow(
      'ne vient pas de cette liaison',
    );
    await expect(
      (await connect((url) => returned(url).replace('127.0.0.1:8765', 'evil.example'))).run,
    ).rejects.toThrow('ne vient pas de cette liaison');
    await expect((await connect((url) => returned(url), { late: true })).run).rejects.toThrow(
      'expiré',
    );
    await expect(
      (await connect((url) => returned(url, { error: 'access_denied' }))).run,
    ).rejects.toThrow('refusée');
    expect(calls.exchange).toHaveLength(exchanges);
    await expect(
      (
        await connect((url) => returned(url), {
          client: { status: 'ready', client: { kind: 'web', clientId: 'id', clientSecret: 's' } },
        } as never)
      ).run,
    ).rejects.toThrow('application web');
    await expect(
      (await connect((url) => returned(url), { client: { status: 'absent' } })).run,
    ).rejects.toThrow('Aucun client Google');
  });
});

describe('the reading of the alerts (decision D3)', () => {
  it('is asked for apart, read-only, and shows the alias once granted', async () => {
    const { browser } = await signedInBrowser(ctx, 'mail-alerts');
    grant = freshGrant('refresh-send');
    let state = (await startLink(browser)).searchParams.get('state') ?? '';
    expect(await googleReturns({ state, code: 'code-a1' })).toBe('done');
    let status = (await browser.get('/api/mail-account')).json<MailStatus>();
    expect(status.alerts).toEqual({ alias: 'mehdi+offres@example.org', granted: false });

    const started = await browser.post('/api/mail-account/link', { readAlerts: true });
    const url = new URL(started.json<{ url: string }>().url);
    expect(url.searchParams.get('scope')).toBe(
      `openid email ${GMAIL_SEND_SCOPE} ${GMAIL_READ_SCOPE}`,
    );
    expect(url.searchParams.get('include_granted_scopes')).toBe('true');
    state = url.searchParams.get('state') ?? '';
    grant = { ...freshGrant('refresh-read'), scopes: [...LINK_SCOPES, GMAIL_READ_SCOPE] };
    expect(await googleReturns({ state, code: 'code-a2' })).toBe('done');
    status = (await browser.get('/api/mail-account')).json<MailStatus>();
    expect(status.alerts).toEqual({ alias: 'mehdi+offres@example.org', granted: true });
    expect(status.account?.scopes).toContain(GMAIL_READ_SCOPE);
    // Never a scope that modifies the mailbox.
    expect(url.searchParams.get('scope')).not.toMatch(
      /gmail\.(modify|compose|insert|labels)|mail\.google\.com/,
    );
  });
});

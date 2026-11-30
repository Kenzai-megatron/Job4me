import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import {
  alertQuery,
  aliasOf,
  authorizationUrl,
  buildMessage,
  GMAIL_SEND_SCOPE,
  gmailReader,
  gmailTransport,
  googleFor,
  googleOAuth,
  type GoogleClient,
  parseGoogleClient,
  pkcePair,
  transportFor,
  unavailableGoogle,
  verifiedEmail,
} from './index';

// Fictitious data only: example.org addresses, made-up tokens. No test reaches Google.

const client: GoogleClient = {
  kind: 'web',
  clientId: 'client-id.apps.example',
  clientSecret: 'client-secret',
};
const mail = {
  from: { name: 'Mehdi Exemple', address: 'mehdi@example.org' },
  to: 'mehdi@example.org',
  subject: 'Job4me : mail de test',
  text: 'Ce message vérifie le chemin des mails.',
};

/** The address of a request, whatever form fetch received it in. */
function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

function idToken(payload: Record<string, unknown>) {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${part({ alg: 'RS256' })}.${part(payload)}.signature`;
}

let realFetch: MockInstance<typeof fetch>;

beforeEach(() => {
  realFetch = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('no network in tests'));
});

afterEach(() => {
  expect(realFetch).not.toHaveBeenCalled();
  realFetch.mockRestore();
});

describe('messages', () => {
  it('builds a plain text message with its attachments', async () => {
    const raw = (
      await buildMessage({
        ...mail,
        attachments: [
          {
            filename: 'CV - Comptable.pdf',
            contentType: 'application/pdf',
            content: Buffer.from('%PDF'),
          },
        ],
      })
    ).toString('utf8');
    expect(raw).toMatch(/^From: Mehdi Exemple <mehdi@example\.org>$/m);
    expect(raw).toMatch(/^To: mehdi@example\.org$/m);
    // The subject is encoded for its accent-free colon and space, the body as UTF-8.
    expect(raw).toMatch(/^Subject: Job4me : mail de test$/m);
    expect(raw).toContain('multipart/mixed');
    expect(raw).toContain('filename="CV - Comptable.pdf"');
    expect(raw).not.toContain('text/html');
  });

  it('refuses a line break in a header and anything but one plain address', async () => {
    await expect(
      buildMessage({ ...mail, subject: 'Objet\r\nBcc: autre@example.org' }),
    ).rejects.toMatchObject({
      code: 'invalid_message',
    });
    for (const to of [
      'a@example.org, b@example.org',
      'Nom <a@example.org>',
      'a@example.org\n',
      'pas-une-adresse',
    ]) {
      await expect(buildMessage({ ...mail, to })).rejects.toMatchObject({
        code: 'invalid_message',
      });
    }
  });
});

describe('the Google client file', () => {
  it('reads the web and desktop clients of the Google Cloud console', () => {
    expect(parseGoogleClient(undefined)).toEqual({ status: 'absent' });
    expect(parseGoogleClient('  ')).toEqual({ status: 'absent' });
    expect(parseGoogleClient('{nope')).toEqual({ status: 'invalid' });
    expect(parseGoogleClient('{"other":{}}')).toEqual({ status: 'invalid' });
    expect(
      parseGoogleClient('{"web":{"client_id":"id","client_secret":"secret","redirect_uris":[]}}'),
    ).toEqual({ status: 'ready', client: { kind: 'web', clientId: 'id', clientSecret: 'secret' } });
    expect(parseGoogleClient('{"installed":{"client_id":"id","client_secret":"secret"}}')).toEqual({
      status: 'ready',
      client: { kind: 'installed', clientId: 'id', clientSecret: 'secret' },
    });
  });
});

describe('the authorization', () => {
  it('asks for offline access with PKCE and the fewest scopes', () => {
    const { verifier, challenge } = pkcePair();
    expect(verifier).toMatch(/^[\w-]{43}$/);
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'));
    const url = new URL(
      authorizationUrl({
        client,
        redirectUri: 'https://job4me.example.org/api/mail/oauth/callback',
        state: 'state-1',
        codeChallenge: challenge,
      }),
    );
    expect(url.origin).toBe('https://accounts.google.com');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: client.clientId,
      redirect_uri: 'https://job4me.example.org/api/mail/oauth/callback',
      response_type: 'code',
      scope: `openid email ${GMAIL_SEND_SCOPE}`,
      state: 'state-1',
      code_challenge: challenge,
      code_challenge_method: 'S256',
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
    });
  });

  it('takes the address from a valid ID token only', () => {
    const now = new Date('2026-11-29T12:00:00Z');
    const valid = {
      iss: 'https://accounts.google.com',
      aud: client.clientId,
      exp: now.getTime() / 1000 + 3600,
      email: 'Mehdi@Example.org',
      email_verified: true,
    };
    expect(verifiedEmail(idToken(valid), client.clientId, now)).toBe('mehdi@example.org');
    expect(verifiedEmail(idToken({ ...valid, aud: 'other' }), client.clientId, now)).toBeNull();
    expect(
      verifiedEmail(idToken({ ...valid, iss: 'evil.example' }), client.clientId, now),
    ).toBeNull();
    expect(verifiedEmail(idToken({ ...valid, exp: 1 }), client.clientId, now)).toBeNull();
    expect(
      verifiedEmail(idToken({ ...valid, email_verified: false }), client.clientId, now),
    ).toBeNull();
    expect(verifiedEmail('garbage', client.clientId, now)).toBeNull();
    expect(verifiedEmail(undefined, client.clientId, now)).toBeNull();
  });
});

describe('the environment picks the transport', () => {
  const smtp = { host: '127.0.0.1', port: 1025 };

  it('never sends through Gmail outside production', async () => {
    expect(transportFor('test', smtp).kind).toBe('simulated');
    expect(transportFor('development', smtp).kind).toBe('mailpit');
    expect(transportFor('production', smtp).kind).toBe('gmail');
    expect(() => gmailTransport('development')).toThrow('google_unavailable');
    expect(() => googleOAuth('test')).toThrow('google_unavailable');
    expect(googleFor('test')).toBe(unavailableGoogle);
    await expect(
      unavailableGoogle.refresh({ client, refreshToken: 'refresh-1' }),
    ).rejects.toMatchObject({ code: 'google_unavailable' });
  });

  it('keeps what the simulated transport sends', async () => {
    const transport = transportFor('test', smtp);
    const sent = await transport.send(mail);
    expect(sent.messageId).toBe('simulated-1');
    expect('sent' in transport && transport.sent).toHaveLength(1);
  });
});

describe('Google, with a fake network', () => {
  it('exchanges the code with its verifier, and reads the grant', async () => {
    const calls: { url: string; body: string }[] = [];
    const fake = vi.fn((url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: urlOf(url), body: typeof init?.body === 'string' ? init.body : '' });
      return Promise.resolve(
        Response.json({
          access_token: 'access-1',
          expires_in: 3599,
          refresh_token: 'refresh-1',
          scope: `${GMAIL_SEND_SCOPE} openid https://www.googleapis.com/auth/userinfo.email`,
          id_token: idToken({
            iss: 'accounts.google.com',
            aud: client.clientId,
            exp: Date.now() / 1000 + 3600,
            email: 'mehdi@example.org',
            email_verified: true,
          }),
        }),
      );
    });
    const google = googleOAuth('production', fake);
    const grant = await google.exchangeCode({
      client,
      code: 'code-1',
      codeVerifier: 'verifier-1',
      redirectUri: 'https://job4me.example.org/api/mail/oauth/callback',
    });
    expect(grant).toEqual({
      accessToken: 'access-1',
      refreshToken: 'refresh-1',
      scopes: [GMAIL_SEND_SCOPE, 'openid', 'https://www.googleapis.com/auth/userinfo.email'],
      email: 'mehdi@example.org',
    });
    expect(calls[0]?.url).toBe('https://oauth2.googleapis.com/token');
    expect(Object.fromEntries(new URLSearchParams(calls[0]?.body))).toMatchObject({
      grant_type: 'authorization_code',
      code: 'code-1',
      code_verifier: 'verifier-1',
      client_id: client.clientId,
    });
  });

  it('says when Google refuses a refresh token, and revokes', async () => {
    const refused = googleOAuth('production', () =>
      Promise.resolve(Response.json({ error: 'invalid_grant' }, { status: 400 })),
    );
    await expect(refused.refresh({ client, refreshToken: 'refresh-1' })).rejects.toMatchObject({
      code: 'link_invalid',
    });
    // A token Google no longer knows is as good as revoked.
    expect(await refused.revoke('refresh-1')).toBe(true);
    const offline = googleOAuth('production', () => Promise.reject(new Error('offline')));
    expect(await offline.revoke('refresh-1')).toBe(false);
    await expect(offline.refresh({ client, refreshToken: 'refresh-1' })).rejects.toMatchObject({
      code: 'google_unavailable',
    });
  });

  it('sends the whole message to Gmail, in its thread', async () => {
    let request: { url: string; headers: Headers; body: string } | undefined;
    const fake = (url: string | URL | Request, init?: RequestInit) => {
      request = {
        url: urlOf(url),
        headers: new Headers(init?.headers),
        body: Buffer.from(init?.body as Buffer).toString('utf8'),
      };
      return Promise.resolve(Response.json({ id: 'message-1', threadId: 'thread-1' }));
    };
    const transport = gmailTransport('production', fake);
    await expect(transport.send(mail)).rejects.toMatchObject({ code: 'unauthorized' });
    const sent = await transport.send(
      { ...mail, threadId: 'thread-0' },
      { accessToken: 'access-1' },
    );
    expect(sent).toEqual({ messageId: 'message-1', threadId: 'thread-1' });
    expect(request?.url).toBe(
      'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=multipart',
    );
    expect(request?.headers.get('authorization')).toBe('Bearer access-1');
    expect(request?.headers.get('content-type')).toMatch(/^multipart\/related; boundary=job4me-/);
    expect(request?.body).toContain('{"threadId":"thread-0"}');
    expect(request?.body).toContain('Content-Type: message/rfc822');
    expect(request?.body).toContain('Subject: Job4me : mail de test');

    const expired = gmailTransport('production', () =>
      Promise.resolve(new Response('{}', { status: 401 })),
    );
    await expect(expired.send(mail, { accessToken: 'old' })).rejects.toMatchObject({
      code: 'unauthorized',
    });
  });
});

describe('the read-only reading (decision D3)', () => {
  it('searches the alias and the known senders only', () => {
    expect(aliasOf('Mehdi.Exemple+autre@example.org', '+offres')).toBe(
      'mehdi.exemple+offres@example.org',
    );
    expect(alertQuery('mehdi+offres@example.org', ['linkedin.com', 'indeed.com'], 3)).toBe(
      'to:mehdi+offres@example.org from:(linkedin.com OR indeed.com) newer_than:3d -in:chats -in:spam',
    );
    expect(() => gmailReader('test')).toThrow('google_unavailable');
  });

  it('reads a message and a thread, with a fake network', async () => {
    const urls: string[] = [];
    const encode = (value: string) => Buffer.from(value).toString('base64url');
    const fake = (url: string | URL | Request) => {
      const address = urlOf(url);
      urls.push(address);
      if (address.includes('/messages?')) {
        return Promise.resolve(Response.json({ messages: [{ id: 'm1' }, { id: 'm2' }] }));
      }
      if (address.includes('/threads/')) {
        return Promise.resolve(
          Response.json({
            messages: [
              {
                internalDate: '1764493200000',
                payload: { headers: [{ name: 'From', value: 'Alex <mehdi@example.org>' }] },
              },
              {
                internalDate: '1764579600000',
                payload: { headers: [{ name: 'From', value: 'RH <rh@exemple-retail.be>' }] },
              },
            ],
          }),
        );
      }
      return Promise.resolve(
        Response.json({
          id: 'm1',
          internalDate: '1764493200000',
          payload: {
            mimeType: 'multipart/alternative',
            headers: [
              { name: 'From', value: 'LinkedIn <jobalerts-noreply@linkedin.com>' },
              { name: 'To', value: 'Alex <mehdi+offres@example.org>' },
              { name: 'Subject', value: 'Nouvelles offres' },
            ],
            parts: [
              { mimeType: 'text/plain', body: { data: encode('Comptable') } },
              { mimeType: 'text/html', body: { data: encode('<a href="x">Comptable</a>') } },
            ],
          },
        }),
      );
    };
    const reader = gmailReader('production', fake);
    expect(await reader.list('access-1', 'to:mehdi+offres@example.org', 20)).toEqual(['m1', 'm2']);
    expect(urls[0]).toContain('maxResults=20');
    const message = await reader.message('access-1', 'm1');
    expect(message).toMatchObject({
      from: 'LinkedIn <jobalerts-noreply@linkedin.com>',
      to: ['mehdi+offres@example.org'],
      html: '<a href="x">Comptable</a>',
      text: 'Comptable',
    });
    const thread = await reader.thread('access-1', 't1');
    expect(thread.map((item) => item.from)).toEqual([
      'Alex <mehdi@example.org>',
      'RH <rh@exemple-retail.be>',
    ]);
    expect(urls.at(-1)).toContain('format=metadata');
  });
});

import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { MailError } from './errors';
import { type GmailReader, type GoogleOAuth, type ReadMessage, verifiedEmail } from './google';
import { buildMessage } from './message';
import type { MailTransport } from './transport';

// The only calls to Google (ADR 0023): the OAuth token endpoints and Gmail's send endpoint, for
// Mehdi's own mailbox. Fixed hosts over HTTPS, short timeouts, never retried here; tokens are
// never logged. Built in production only: elsewhere the environment picks Mailpit or the
// simulated transport, and `unavailableGoogle`.

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const SEND_URL =
  'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=multipart';
const TIMEOUT_MS = 15_000;
const SEND_TIMEOUT_MS = 60_000;

type Fetch = typeof fetch;
export type Environment = 'development' | 'test' | 'production';

const tokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number(),
  refresh_token: z.string().min(1).optional(),
  scope: z.string().optional(),
  id_token: z.string().optional(),
});
const errorSchema = z.object({ error: z.string() });

function onlyInProduction(env: Environment) {
  if (env !== 'production') throw new MailError('google_unavailable');
}

async function post(fetchImpl: Fetch, url: string, form: Record<string, string>) {
  try {
    return await fetchImpl(url, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new MailError('google_unavailable');
  }
}

/** Google refuses a code or a refresh token with 400 invalid_grant: link again. */
async function tokenResponse(response: Response) {
  const body: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = errorSchema.safeParse(body);
    if (error.success && error.data.error === 'invalid_grant') {
      throw new MailError('link_invalid', response.status);
    }
    throw new MailError(response.status === 429 ? 'rate_limited' : 'send_failed', response.status);
  }
  const parsed = tokenSchema.safeParse(body);
  if (!parsed.success) throw new MailError('send_failed', response.status);
  return parsed.data;
}

/** Google's OAuth endpoints, in production only. */
export function googleOAuth(env: Environment, fetchImpl: Fetch = fetch): GoogleOAuth {
  onlyInProduction(env);
  return {
    async exchangeCode({ client, code, codeVerifier, redirectUri }) {
      const token = await tokenResponse(
        await post(fetchImpl, TOKEN_URL, {
          grant_type: 'authorization_code',
          code,
          code_verifier: codeVerifier,
          redirect_uri: redirectUri,
          client_id: client.clientId,
          client_secret: client.clientSecret,
        }),
      );
      return {
        accessToken: token.access_token,
        refreshToken: token.refresh_token ?? null,
        scopes: (token.scope ?? '').split(' ').filter(Boolean),
        email: verifiedEmail(token.id_token, client.clientId, new Date()),
      };
    },
    async refresh({ client, refreshToken }) {
      const token = await tokenResponse(
        await post(fetchImpl, TOKEN_URL, {
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
          client_id: client.clientId,
          client_secret: client.clientSecret,
        }),
      );
      return { accessToken: token.access_token, expiresInSeconds: token.expires_in };
    },
    async revoke(token) {
      try {
        const response = await post(fetchImpl, REVOKE_URL, { token });
        // 400: the token was no longer valid, which is what a revocation wants.
        return response.ok || response.status === 400;
      } catch {
        return false;
      }
    },
  };
}

const sentSchema = z.object({ id: z.string().min(1), threadId: z.string().min(1).optional() });

/**
 * Production: Gmail's send endpoint, as Mehdi, with the access token of his mailbox. The message
 * travels whole (message/rfc822), with its thread for a follow-up.
 */
export function gmailTransport(env: Environment, fetchImpl: Fetch = fetch): MailTransport {
  onlyInProduction(env);
  return {
    kind: 'gmail',
    async send(mail, auth) {
      if (!auth) throw new MailError('unauthorized');
      const raw = await buildMessage(mail);
      const boundary = `job4me-${randomBytes(16).toString('hex')}`;
      const metadata = JSON.stringify(mail.threadId ? { threadId: mail.threadId } : {});
      const body = Buffer.concat([
        Buffer.from(
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n` +
            `--${boundary}\r\nContent-Type: message/rfc822\r\n\r\n`,
        ),
        raw,
        Buffer.from(`\r\n--${boundary}--\r\n`),
      ]);
      let response: Response;
      try {
        response = await fetchImpl(SEND_URL, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${auth.accessToken}`,
            'content-type': `multipart/related; boundary=${boundary}`,
          },
          body,
          signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
        });
      } catch {
        throw new MailError('google_unavailable');
      }
      if (!response.ok) {
        const code =
          response.status === 401
            ? 'unauthorized'
            : response.status === 429
              ? 'rate_limited'
              : 'send_failed';
        throw new MailError(code, response.status);
      }
      const parsed = sentSchema.safeParse(await response.json().catch(() => ({})));
      if (!parsed.success) throw new MailError('send_failed', response.status);
      return { messageId: parsed.data.id, threadId: parsed.data.threadId ?? null };
    },
  };
}

const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';

const headerSchema = z.object({ name: z.string(), value: z.string() });
interface Part {
  mimeType?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string };
  parts?: Part[];
}
const partSchema: z.ZodType<Part> = z.lazy(() =>
  z.object({
    mimeType: z.string().optional(),
    headers: z.array(headerSchema).optional(),
    body: z.object({ data: z.string().optional() }).optional(),
    parts: z.array(partSchema).optional(),
  }),
);
const listSchema = z.object({ messages: z.array(z.object({ id: z.string() })).optional() });
const messageSchema = z.object({ id: z.string(), internalDate: z.string(), payload: partSchema });
const threadSchema = z.object({
  messages: z.array(z.object({ internalDate: z.string(), payload: partSchema })).optional(),
});

function header(part: Part, name: string): string {
  return part.headers?.find((item) => item.name.toLowerCase() === name.toLowerCase())?.value ?? '';
}

/** The first part of a MIME type, depth first: the HTML of an alert, or its plain text. */
function bodyOf(part: Part, mimeType: string): string | null {
  if (part.mimeType === mimeType && part.body?.data) {
    return Buffer.from(part.body.data, 'base64url').toString('utf8');
  }
  for (const child of part.parts ?? []) {
    const found = bodyOf(child, mimeType);
    if (found !== null) return found;
  }
  return null;
}

/** The read-only Gmail API, in production only (decision D3, ADR 0025). */
export function gmailReader(env: Environment, fetchImpl: Fetch = fetch): GmailReader {
  onlyInProduction(env);
  const get = async <T>(accessToken: string, url: string, schema: z.ZodType<T>): Promise<T> => {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        headers: { authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new MailError('google_unavailable');
    }
    if (!response.ok) {
      throw new MailError(
        response.status === 401
          ? 'unauthorized'
          : response.status === 429
            ? 'rate_limited'
            : 'send_failed',
        response.status,
      );
    }
    const parsed = schema.safeParse(await response.json().catch(() => ({})));
    if (!parsed.success) throw new MailError('send_failed', response.status);
    return parsed.data;
  };
  return {
    async list(accessToken, query, max) {
      const url = new URL(`${GMAIL_API}/messages`);
      url.searchParams.set('q', query);
      url.searchParams.set('maxResults', String(max));
      const data = await get(accessToken, url.href, listSchema);
      return (data.messages ?? []).map((message) => message.id);
    },
    async message(accessToken, id): Promise<ReadMessage> {
      const data = await get(
        accessToken,
        `${GMAIL_API}/messages/${encodeURIComponent(id)}?format=full`,
        messageSchema,
      );
      return {
        id: data.id,
        from: header(data.payload, 'From'),
        to: [
          header(data.payload, 'To'),
          header(data.payload, 'Delivered-To'),
          header(data.payload, 'Cc'),
        ]
          .join(',')
          .split(',')
          .map((value) => (/<([^>]+)>/.exec(value)?.[1] ?? value).trim().toLowerCase())
          .filter(Boolean),
        subject: header(data.payload, 'Subject'),
        date: new Date(Number(data.internalDate)),
        html: bodyOf(data.payload, 'text/html'),
        text: bodyOf(data.payload, 'text/plain'),
      };
    },
    async thread(accessToken, id) {
      const url = new URL(`${GMAIL_API}/threads/${encodeURIComponent(id)}`);
      url.searchParams.set('format', 'metadata');
      url.searchParams.append('metadataHeaders', 'From');
      const data = await get(accessToken, url.href, threadSchema);
      return (data.messages ?? []).map((message) => ({
        from: header(message.payload, 'From'),
        date: new Date(Number(message.internalDate)),
      }));
    },
  };
}

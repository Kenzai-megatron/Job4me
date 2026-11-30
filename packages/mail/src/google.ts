import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { MailError } from './errors';

// The link with Google (ADR 0023): an OAuth client of Mehdi's Google Cloud project, the code
// flow with PKCE, the fewest scopes. Pure functions here; the calls to Google are in google-http.

/** Sending mail as Mehdi, nothing else on the mailbox. */
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send';
/**
 * Reading, never changing (decision D3, ADR 0025): the alerts of the alias and the answers in the
 * thread of an application. Asked for apart, never a scope that modifies.
 */
export const GMAIL_READ_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
/** The linked mailbox's address: `gmail.send` alone cannot read it (non-sensitive scopes). */
export const IDENTITY_SCOPES = ['openid', 'email'] as const;
export const LINK_SCOPES: readonly string[] = [...IDENTITY_SCOPES, GMAIL_SEND_SCOPE];

/** « Web application » for the link from Settings, « Desktop app » for the mail:connect command. */
export interface GoogleClient {
  kind: 'web' | 'installed';
  clientId: string;
  clientSecret: string;
}

export type GoogleClientFile =
  { status: 'absent' } | { status: 'invalid' } | { status: 'ready'; client: GoogleClient };

const credentials = z.object({ client_id: z.string().min(1), client_secret: z.string().min(1) });
const clientFileSchema = z.union([
  z.object({ web: credentials }),
  z.object({ installed: credentials }),
]);

/** The client from the JSON file the Google Cloud console downloads (secrets/google_oauth_client). */
export function parseGoogleClient(json: string | undefined): GoogleClientFile {
  if (!json?.trim()) return { status: 'absent' };
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { status: 'invalid' };
  }
  const parsed = clientFileSchema.safeParse(data);
  if (!parsed.success) return { status: 'invalid' };
  const web = 'web' in parsed.data;
  const value = 'web' in parsed.data ? parsed.data.web : parsed.data.installed;
  return {
    status: 'ready',
    client: {
      kind: web ? 'web' : 'installed',
      clientId: value.client_id,
      clientSecret: value.client_secret,
    },
  };
}

/** A PKCE verifier of 256 random bits and its S256 challenge (RFC 7636). */
export function pkcePair(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url') };
}

/** Google's consent page: offline access and a fresh consent, so a refresh token comes back. */
export function authorizationUrl(input: {
  client: GoogleClient;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scopes?: readonly string[];
}): string {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: input.client.clientId,
    redirect_uri: input.redirectUri,
    response_type: 'code',
    scope: (input.scopes ?? LINK_SCOPES).join(' '),
    state: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
  }).toString();
  return url.toString();
}

/** What a successful code exchange brings: the tokens, the scopes granted, the address. */
export interface TokenGrant {
  accessToken: string;
  refreshToken: string | null;
  scopes: string[];
  /** The verified address of the mailbox, from the ID token; null when absent or unverified. */
  email: string | null;
}

export interface AccessToken {
  accessToken: string;
  expiresInSeconds: number;
}

/** Google's token endpoints; tests and every environment but production use another one. */
export interface GoogleOAuth {
  exchangeCode(input: {
    client: GoogleClient;
    code: string;
    codeVerifier: string;
    redirectUri: string;
  }): Promise<TokenGrant>;
  refresh(input: { client: GoogleClient; refreshToken: string }): Promise<AccessToken>;
  /** Revokes a token at Google; false when Google could not be reached. */
  revoke(token: string): Promise<boolean>;
}

const idTokenSchema = z.object({
  iss: z.enum(['accounts.google.com', 'https://accounts.google.com']),
  aud: z.string(),
  exp: z.number(),
  email: z.string().optional(),
  email_verified: z.boolean().optional(),
});

/**
 * The verified address in an ID token received straight from Google's token endpoint over TLS:
 * its issuer, audience and expiry are checked; the signature check is not needed for a token
 * received this way (OpenID Connect Core, section 3.1.3.7).
 */
export function verifiedEmail(
  idToken: string | undefined,
  clientId: string,
  now: Date,
): string | null {
  const payload = idToken?.split('.')[1];
  if (!payload) return null;
  let data: unknown;
  try {
    data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const parsed = idTokenSchema.safeParse(data);
  if (!parsed.success) return null;
  const token = parsed.data;
  if (token.aud !== clientId || token.exp * 1000 <= now.getTime()) return null;
  if (!token.email || token.email_verified !== true) return null;
  return token.email.toLowerCase();
}

/** Outside production, Google is never called: every method refuses (ADR 0023). */
export const unavailableGoogle: GoogleOAuth = {
  exchangeCode: () => Promise.reject(new MailError('google_unavailable')),
  refresh: () => Promise.reject(new MailError('google_unavailable')),
  revoke: () => Promise.resolve(false),
};

/** « mehdi+offres@gmail.com » from the linked address and the alias's suffix (ADR 0025). */
export function aliasOf(address: string, suffix: string): string {
  const [local, domain] = address.split('@');
  return `${(local ?? '').split('+')[0]}${suffix}@${domain ?? ''}`.toLowerCase();
}

/**
 * The Gmail search of the alerts: the alias only, the known senders only, the last days only;
 * the chats and the spam out. Every reading of the mailbox goes through it (threat 7).
 */
export function alertQuery(alias: string, senders: readonly string[], days: number): string {
  return `to:${alias} from:(${senders.join(' OR ')}) newer_than:${days}d -in:chats -in:spam`;
}

/** A mail as read, held in memory for the reading only: never stored. */
export interface ReadMessage {
  id: string;
  from: string;
  to: string[];
  subject: string;
  date: Date;
  html: string | null;
  text: string | null;
}

/** Read-only access to the mailbox (decision D3): the search, a message, a thread's senders. */
export interface GmailReader {
  list(accessToken: string, query: string, max: number): Promise<string[]>;
  message(accessToken: string, id: string): Promise<ReadMessage>;
  thread(accessToken: string, id: string): Promise<{ from: string; date: Date }[]>;
}

/** Outside production, the mailbox is never read: every method refuses. */
export const unavailableReader: GmailReader = {
  list: () => Promise.reject(new MailError('google_unavailable')),
  message: () => Promise.reject(new MailError('google_unavailable')),
  thread: () => Promise.reject(new MailError('google_unavailable')),
};

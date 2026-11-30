import { type GmailReader, type GoogleOAuth, unavailableGoogle, unavailableReader } from './google';
import { type Environment, gmailReader, gmailTransport, googleOAuth } from './google-http';
import { mailpitTransport, type MailTransport, simulatedTransport } from './transport';

/**
 * The environment picks the transport, never a setting: Gmail in production only, Mailpit in
 * development, the simulated transport in tests and CI (CLAUDE.md, ADR 0023).
 */
export function transportFor(
  env: Environment,
  smtp: { host: string; port: number },
): MailTransport {
  if (env === 'production') return gmailTransport(env);
  if (env === 'development') return mailpitTransport(smtp);
  return simulatedTransport();
}

/** Google's endpoints in production; elsewhere a client that never calls them. */
export function googleFor(env: Environment): GoogleOAuth {
  return env === 'production' ? googleOAuth(env) : unavailableGoogle;
}

/** The read-only reader of the mailbox in production; elsewhere one that never reads. */
export function readerFor(env: Environment): GmailReader {
  return env === 'production' ? gmailReader(env) : unavailableReader;
}

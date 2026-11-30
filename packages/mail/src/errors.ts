/** Why a mail or the link with Google failed: a stable code the API translates. */
export type MailErrorCode =
  /** A header carries a line break, or an address is not a single plain address. */
  | 'invalid_message'
  /** Google refused the code or the refresh token: the mailbox must be linked again. */
  | 'link_invalid'
  /** Gmail refused the access token. */
  | 'unauthorized'
  /** Gmail or Google asks to slow down (429). */
  | 'rate_limited'
  /** Gmail or Google answered with another error. */
  | 'send_failed'
  /** Google is out of reach: never outside production, or the network failed. */
  | 'google_unavailable';

export class MailError extends Error {
  override name = 'MailError';

  constructor(
    readonly code: MailErrorCode,
    readonly status?: number,
  ) {
    super(code);
  }
}

export { MailError, type MailErrorCode } from './errors';
export {
  authorizationUrl,
  GMAIL_SEND_SCOPE,
  type AccessToken,
  type GoogleClient,
  type GoogleClientFile,
  type GoogleOAuth,
  IDENTITY_SCOPES,
  LINK_SCOPES,
  parseGoogleClient,
  pkcePair,
  type TokenGrant,
  unavailableGoogle,
  verifiedEmail,
} from './google';
export { type Environment, gmailTransport, googleOAuth } from './google-http';
export { type Attachment, buildMessage, isPlainAddress, type OutgoingMail } from './message';
export {
  mailpitTransport,
  type MailTransport,
  type SentMail,
  simulatedTransport,
  type SimulatedTransport,
  type TransportKind,
} from './transport';
export { googleFor, transportFor } from './select';

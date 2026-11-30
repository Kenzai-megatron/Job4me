export { MailError, type MailErrorCode } from './errors';
export {
  alertQuery,
  aliasOf,
  authorizationUrl,
  GMAIL_READ_SCOPE,
  GMAIL_SEND_SCOPE,
  type GmailReader,
  type AccessToken,
  type GoogleClient,
  type GoogleClientFile,
  type GoogleOAuth,
  IDENTITY_SCOPES,
  LINK_SCOPES,
  parseGoogleClient,
  pkcePair,
  type ReadMessage,
  type TokenGrant,
  unavailableGoogle,
  unavailableReader,
  verifiedEmail,
} from './google';
export { type Environment, gmailReader, gmailTransport, googleOAuth } from './google-http';
export { type Attachment, buildMessage, isPlainAddress, type OutgoingMail } from './message';
export {
  mailpitTransport,
  type MailTransport,
  type SentMail,
  simulatedTransport,
  type SimulatedTransport,
  type TransportKind,
} from './transport';
export { googleFor, readerFor, transportFor } from './select';

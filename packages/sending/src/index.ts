// Pure: the recipient, the window, the rules and the final check.
export { checkPieces, type DocumentProblem, type DossierPieces } from './checks';
export {
  chooseRecipient,
  domainMatchesCompany,
  extractAddresses,
  type RecipientChoice,
  type RecipientReason,
} from './recipient';
export {
  evaluate,
  type Evaluation,
  type Finding,
  type GateName,
  type GuardName,
  maySchedule,
  type SendContext,
  type SendRules,
} from './rules';
export { addWorkingDays, inWindow, nextInWindow, type SendWindow } from './window';
// The week of the quota lives with the plans (ADR 0026).
export { weekStart } from '@job4me/plans';
// With the database: Mehdi's rules, the pieces, the identity of the header, the mailbox, and the
// evaluation of an application.
export {
  type ApplicationEvaluation,
  evaluateApplication,
  offerTextOf,
  recipientOf,
  windowRules,
} from './context';
export { loadIdentity, NO_IDENTITY } from './identity';
export {
  accessTokenFor,
  MailboxError,
  mailboxOf,
  refreshTokenAad,
  refreshTokenOf,
} from './mailbox';
export { loadPieces, type Pieces } from './pieces';
export {
  defaultRules,
  mailsSentSince,
  rulesOf,
  sendsSince,
  type StoredRules,
  writeRules,
} from './store';
export { lastWeekNumbers, weeklySummary } from './summary';

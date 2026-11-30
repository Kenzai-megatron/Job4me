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
export { inWindow, nextInWindow, type SendWindow } from './window';

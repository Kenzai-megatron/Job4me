import type { ApplicationSending } from '@job4me/contracts';
import type { ApplicationRow, Transaction } from '@job4me/db';
import { type ApplicationEvaluation, evaluateApplication, mailboxOf } from '@job4me/sending';
import type { AppDeps } from '../../context';
import { clock } from '../auth/clock';
import { isTestProfile } from '../auth/guards';
import { mailOf } from '../mail/account';

// The API's side of the evaluation (ADR 0024): the transport of this server says whether a
// mailbox is needed; the rules themselves are read and weighed by @job4me/sending.

export async function mailboxReady(tx: Transaction, deps: AppDeps, userId: string) {
  if (mailOf(deps).transport.kind !== 'gmail') return true;
  // A test profile's sends are simulated (ADR 0031): no mailbox is needed.
  if (await isTestProfile(deps, userId)) return true;
  const row = await mailboxOf(tx, userId);
  return Boolean(row && !row.invalidAt);
}

export async function evaluationOf(
  tx: Transaction,
  deps: AppDeps,
  userId: string,
  row: ApplicationRow,
): Promise<ApplicationEvaluation> {
  return evaluateApplication(tx, {
    userId,
    row,
    settings: deps.config.settings,
    now: clock(deps)(),
    mailboxReady: await mailboxReady(tx, deps, userId),
  });
}

export async function sendingOf(
  tx: Transaction,
  deps: AppDeps,
  userId: string,
  row: ApplicationRow,
): Promise<ApplicationSending | null> {
  if (row.channel !== 'mail') return null;
  return (await evaluationOf(tx, deps, userId, row)).sending;
}

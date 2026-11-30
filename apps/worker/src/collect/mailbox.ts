import type { AlertMessage, MailboxReader } from '@job4me/collect';
import type { Settings } from '@job4me/config';
import { type Database, withUser } from '@job4me/db';
import {
  alertQuery,
  aliasOf,
  GMAIL_READ_SCOPE,
  type GmailReader,
  type GoogleClientFile,
  type GoogleOAuth,
} from '@job4me/mail';
import { accessTokenFor, mailboxOf } from '@job4me/sending';

// The alerts' mailbox (decision D3, ADR 0025): only once Mehdi granted the read-only scope, only
// the mails to his alias from the known senders of the last days. Each mail is checked twice
// (the Gmail search, then its own headers) and handed over without being stored.

export interface AlertsDeps {
  db: Database;
  settings: Settings;
  keys: { mailToken: Buffer };
  mail: { google: GoogleOAuth; client: GoogleClientFile; reader: GmailReader };
  now?: () => Date;
}

function senderDomain(from: string): string {
  const address = /<([^>]+)>/.exec(from)?.[1] ?? from;
  return address.split('@')[1]?.trim().toLowerCase() ?? '';
}

/** A known sender: one of the domains of the configuration, or one of their subdomains. */
export function knownSender(from: string, senders: readonly string[]): boolean {
  const domain = senderDomain(from);
  return senders.some((sender) => domain === sender || domain.endsWith(`.${sender}`));
}

/** The reader of the alerts of an account, or null while the read-only scope is not granted. */
export function alertsMailbox(deps: AlertsDeps) {
  return async (userId: string): Promise<MailboxReader | null> => {
    const box = await withUser(deps.db, userId, (tx) => mailboxOf(tx, userId));
    if (!box || box.invalidAt || !box.scopes.includes(GMAIL_READ_SCOPE)) return null;
    const { aliasSuffix, senders, days, maxMessages } = deps.settings.mail.alerts;
    const alias = aliasOf(box.address, aliasSuffix);
    return {
      async read(): Promise<AlertMessage[]> {
        const { accessToken } = await accessTokenFor({
          db: deps.db,
          keys: deps.keys,
          google: deps.mail.google,
          client: deps.mail.client,
          userId,
          now: (deps.now ?? (() => new Date()))(),
        });
        const ids = await deps.mail.reader.list(
          accessToken,
          alertQuery(alias, senders, days),
          maxMessages,
        );
        const messages: AlertMessage[] = [];
        for (const id of ids) {
          const message = await deps.mail.reader.message(accessToken, id);
          // Twice sure: addressed to the alias, from a known sender (threat 7).
          if (!message.to.includes(alias) || !knownSender(message.from, senders)) continue;
          messages.push({
            from: message.from,
            subject: message.subject,
            date: message.date,
            html: message.html,
            text: message.text,
          });
        }
        return messages;
      },
    };
  };
}

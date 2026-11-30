import { parseAlert } from '@job4me/collect';
import type { Config } from '@job4me/config';
import { type Database, eq, schema, sql, withUser } from '@job4me/db';
import {
  alertQuery,
  aliasOf,
  GMAIL_READ_SCOPE,
  type GmailReader,
  type GoogleClientFile,
  type GoogleOAuth,
} from '@job4me/mail';
import { accessTokenFor, MailboxError, mailboxOf } from '@job4me/sending';
import { CliError } from './commands';

// `alerts:probe`: the real request of the alerts' source (CLAUDE.md: probe a source before
// trusting its connector), on the home machine. It reads the alerts of the alias as the source
// would, and prints per sender how many mails and offer links it found, with a few titles:
// nothing is stored, nothing is marked read.

export async function alertsProbe(input: {
  db: Database;
  config: Config;
  keys: { mailToken: Buffer };
  google: GoogleOAuth;
  client: GoogleClientFile;
  reader: GmailReader;
  email: string;
  print: (line: string) => void;
}) {
  const [user] = await input.db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(sql`lower(${schema.users.email})`, input.email.trim().toLowerCase()));
  if (!user) throw new CliError('Aucun compte avec cette adresse.');
  const box = await withUser(input.db, user.id, (tx) => mailboxOf(tx, user.id));
  if (!box || !box.scopes.includes(GMAIL_READ_SCOPE)) {
    throw new CliError(
      'La lecture des alertes n’est pas autorisée : Paramètres > Boîte mail > Autoriser la lecture des alertes.',
    );
  }
  const settings = input.config.settings;
  const { aliasSuffix, senders, days, maxMessages } = settings.mail.alerts;
  const alias = aliasOf(box.address, aliasSuffix);
  let accessToken: string;
  try {
    ({ accessToken } = await accessTokenFor({
      db: input.db,
      keys: input.keys,
      google: input.google,
      client: input.client,
      userId: user.id,
      now: new Date(),
    }));
  } catch (error) {
    throw new CliError(
      error instanceof MailboxError && error.code === 'link_invalid'
        ? 'Google a refusé le jeton : liez la boîte à nouveau.'
        : 'Google n’a pas pu être joint : réessayez plus tard.',
    );
  }
  const query = alertQuery(alias, senders, days);
  input.print(`Recherche : ${query}`);
  const ids = await input.reader.list(accessToken, query, maxMessages);
  const bySender = new Map<string, { mails: number; links: number; titles: string[] }>();
  for (const id of ids) {
    const message = await input.reader.message(accessToken, id);
    if (!message.to.includes(alias)) continue;
    const sender = (/<([^>]+)>/.exec(message.from)?.[1] ?? message.from).split('@')[1] ?? '?';
    const { offers, links } = parseAlert(
      {
        from: message.from,
        subject: message.subject,
        date: message.date,
        html: message.html,
        text: message.text,
      },
      settings.collect.schedule.timeZone,
    );
    const entry = bySender.get(sender) ?? { mails: 0, links: 0, titles: [] };
    entry.mails += 1;
    entry.links += links;
    entry.titles.push(...offers.map((offer) => offer.title).slice(0, 3 - entry.titles.length));
    bySender.set(sender, entry);
  }
  if (bySender.size === 0) {
    input.print(`Aucune alerte reçue sur ${alias} ces ${days} derniers jours.`);
    return;
  }
  for (const [sender, entry] of bySender) {
    input.print(`${sender} : ${entry.mails} mail(s), ${entry.links} lien(s) d'offre`);
    for (const title of entry.titles) input.print(`  · ${title}`);
    if (entry.links === 0)
      input.print('  ! aucune offre lue : la lecture de ce site est à affiner.');
  }
}

import { type Database, eq, schema, sql } from '@job4me/db';
import {
  authorizationUrl,
  GMAIL_READ_SCOPE,
  LINK_SCOPES,
  type GoogleClientFile,
  type GoogleOAuth,
  MailError,
  pkcePair,
} from '@job4me/mail';
import { randomToken, safeEqual } from '@job4me/security';
import type { Keys } from '../context';
import { checkGrant, saveAccount } from '../modules/mail/account';
import { CliError } from './commands';

// `mail:connect`: the fallback link (ADR 0023) when Google refuses the Tailscale address. A
// « desktop app » client, Google's return on 127.0.0.1, where nothing listens: Mehdi pastes the
// address his browser shows. The state and the PKCE verifier stay in this process, used once.

export const COMMAND_REDIRECT_URI = 'http://127.0.0.1:8765/';

export interface MailConnectInput {
  db: Database;
  keys: Pick<Keys, 'mailToken'>;
  google: GoogleOAuth;
  client: GoogleClientFile;
  email: string;
  /** Asks for the reading of the alerts too (decision D3): read-only, never a scope that modifies. */
  readAlerts?: boolean;
  /** How long the pasted address stays acceptable (the link's state lifetime). */
  ttlMs: number;
  ask: (question: string) => Promise<string>;
  print: (line: string) => void;
  now: () => Date;
}

const GUIDE = 'docs/guide/gmail.md';

/** Links the mailbox of an account; returns its address. */
export async function mailConnect(input: MailConnectInput): Promise<string> {
  if (input.client.status === 'absent') {
    throw new CliError(
      `Aucun client Google : déposez le fichier JSON du client OAuth dans secrets/google_oauth_client, puis redémarrez Job4me (${GUIDE}).`,
    );
  }
  if (input.client.status === 'invalid') {
    throw new CliError(
      `secrets/google_oauth_client n'est pas un client OAuth Google : téléchargez à nouveau son fichier JSON (${GUIDE}).`,
    );
  }
  const client = input.client.client;
  if (client.kind !== 'installed') {
    throw new CliError(
      'Ce client Google est une « application web » : liez la boîte depuis Paramètres > Boîte mail. La commande demande un client « application de bureau ».',
    );
  }
  const [user] = await input.db
    .select({ id: schema.users.id, status: schema.users.status })
    .from(schema.users)
    .where(eq(sql`lower(${schema.users.email})`, input.email.trim().toLowerCase()));
  if (user?.status !== 'active') throw new CliError('Aucun compte actif avec cette adresse.');

  const state = randomToken(32);
  const { verifier, challenge } = pkcePair();
  const started = input.now();
  const url = authorizationUrl({
    client,
    redirectUri: COMMAND_REDIRECT_URI,
    state,
    codeChallenge: challenge,
    scopes: input.readAlerts ? [...LINK_SCOPES, GMAIL_READ_SCOPE] : LINK_SCOPES,
  });
  input.print(`\n1. Ouvrez cette adresse dans le navigateur de cette machine :\n\n  ${url}\n`);
  input.print(
    "2. Autorisez Job4me à envoyer des e-mails en votre nom. Le navigateur affiche ensuite une erreur de connexion : c'est normal.",
  );
  input.print("3. Copiez l'adresse complète de la barre d'adresse et collez-la ci-dessous.\n");
  const answer = (await input.ask('Adresse : ')).trim();

  if (input.now().getTime() - started.getTime() > input.ttlMs) {
    throw new CliError('La liaison a expiré : relancez la commande.');
  }
  let returned: URL;
  try {
    returned = new URL(answer);
  } catch {
    throw new CliError("Ce n'est pas une adresse : relancez la commande.");
  }
  const params = returned.searchParams;
  if (
    `${returned.origin}/` !== COMMAND_REDIRECT_URI ||
    !safeEqual(Buffer.from(params.get('state') ?? ''), Buffer.from(state))
  ) {
    throw new CliError('Cette adresse ne vient pas de cette liaison : relancez la commande.');
  }
  if (params.get('error')) throw new CliError("Autorisation refusée chez Google : rien n'est lié.");
  const code = params.get('code');
  if (!code) throw new CliError('Cette adresse ne porte pas de code : relancez la commande.');

  let grant;
  try {
    grant = await input.google.exchangeCode({
      client,
      code,
      codeVerifier: verifier,
      redirectUri: COMMAND_REDIRECT_URI,
    });
  } catch (error) {
    throw new CliError(
      error instanceof MailError && error.code === 'google_unavailable'
        ? "Google n'est joignable qu'en production, sur la machine de la maison."
        : 'Google a refusé ce code : relancez la commande.',
    );
  }
  const problem = await checkGrant(input, grant);
  if (problem === 'missing_scope') {
    throw new CliError(
      "L'envoi d'e-mails en votre nom n'a pas été accordé : relancez la commande et cochez-le.",
    );
  }
  if (problem || !grant.refreshToken || !grant.email) {
    throw new CliError(
      "Google n'a pas donné d'adresse vérifiée ou de jeton durable : relancez la commande.",
    );
  }
  const replaced = await saveAccount(
    input,
    user.id,
    { ...grant, refreshToken: grant.refreshToken, email: grant.email },
    { now: input.now(), actorType: 'cli', via: 'command' },
  );
  if (replaced && replaced !== grant.refreshToken) await input.google.revoke(replaced);
  return grant.email;
}

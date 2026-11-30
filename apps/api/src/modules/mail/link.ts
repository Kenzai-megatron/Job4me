import { randomUUID } from 'node:crypto';
import type { MailLinkOutcome } from '@job4me/contracts';
import { and, eq, isNull, recordAudit, schema } from '@job4me/db';
import { authorizationUrl, GMAIL_READ_SCOPE, LINK_SCOPES, pkcePair } from '@job4me/mail';
import { aadFor, decrypt, encrypt, randomToken, sha256 } from '@job4me/security';
import type { AppDeps } from '../../context';
import { addMs } from '../auth/clock';
import { checkGrant, mailOf, redirectUri, saveAccount, webClient } from './account';

// The link from Settings (ADR 0023, decision D1). Google's return carries no session cookie
// (strict mode): the link rests on a random state of 256 bits, created by Mehdi's session, kept
// here hashed with its PKCE verifier (encrypted), valid 10 minutes and used once.

const PURPOSE = 'mail_link';
const verifierAad = (tokenId: string) => aadFor('one_time_token', 'secret_ciphertext', tokenId);

/** A new link: an earlier one stops working. Returns Google's consent page. */
export async function startLink(
  deps: AppDeps,
  userId: string,
  now: Date,
  options: { readAlerts: boolean } = { readAlerts: false },
): Promise<string> {
  const client = webClient(mailOf(deps));
  if (!client) throw new Error('no web client');
  const state = randomToken(32);
  const { verifier, challenge } = pkcePair();
  const id = randomUUID();
  await deps.db.transaction(async (tx) => {
    await tx
      .update(schema.oneTimeTokens)
      .set({ consumedAt: now })
      .where(
        and(
          eq(schema.oneTimeTokens.userId, userId),
          eq(schema.oneTimeTokens.purpose, PURPOSE),
          isNull(schema.oneTimeTokens.consumedAt),
        ),
      );
    await tx.insert(schema.oneTimeTokens).values({
      id,
      userId,
      purpose: PURPOSE,
      tokenHash: sha256(state),
      secretCiphertext: encrypt(deps.keys.mailToken, verifier, verifierAad(id)),
      expiresAt: addMs(now, deps.config.settings.mail.gmail.linkStateTtlMs),
    });
  });
  return authorizationUrl({
    client,
    redirectUri: redirectUri(deps.config),
    state,
    codeChallenge: challenge,
    // The reading of the alerts is asked for apart (decision D3), never a scope that modifies.
    scopes: options.readAlerts ? [...LINK_SCOPES, GMAIL_READ_SCOPE] : LINK_SCOPES,
  });
}

export interface CallbackQuery {
  state?: string | undefined;
  code?: string | undefined;
  error?: string | undefined;
}

/**
 * Google's return: the state is consumed first, whatever follows, so it never serves twice; a
 * token is kept only for a valid state, a checked grant and an active account.
 */
export async function finishLink(
  deps: AppDeps,
  query: CallbackQuery,
  now: Date,
  requestId: string,
): Promise<MailLinkOutcome> {
  const mail = mailOf(deps);
  const failed = async (outcome: MailLinkOutcome, userId: string | null) => {
    await recordAudit(deps.db, {
      actorType: userId ? 'user' : 'system',
      actorUserId: userId,
      action: 'mail.link_failed',
      outcome: 'failure',
      requestId,
      metadata: { reason: outcome },
    });
    return outcome;
  };
  if (!query.state) return failed('refused', null);
  const [token] = await deps.db
    .update(schema.oneTimeTokens)
    .set({ consumedAt: now })
    .where(
      and(
        eq(schema.oneTimeTokens.tokenHash, sha256(query.state)),
        eq(schema.oneTimeTokens.purpose, PURPOSE),
        isNull(schema.oneTimeTokens.consumedAt),
      ),
    )
    .returning();
  if (!token) return failed('refused', null);
  if (token.expiresAt.getTime() <= now.getTime()) return failed('expired', token.userId);
  const [user] = await deps.db
    .select({ status: schema.users.status })
    .from(schema.users)
    .where(eq(schema.users.id, token.userId));
  if (user?.status !== 'active') return failed('refused', token.userId);
  if (query.error) {
    return failed(query.error === 'access_denied' ? 'cancelled' : 'failed', token.userId);
  }
  const client = webClient(mail);
  if (!query.code || !token.secretCiphertext || !client) return failed('refused', token.userId);

  const codeVerifier = decrypt(
    deps.keys.mailToken,
    token.secretCiphertext,
    verifierAad(token.id),
  ).toString('utf8');
  let grant;
  try {
    grant = await mail.google.exchangeCode({
      client,
      code: query.code,
      codeVerifier,
      redirectUri: redirectUri(deps.config),
    });
  } catch {
    return failed('failed', token.userId);
  }
  const problem = await checkGrant(mail, grant);
  if (problem || !grant.refreshToken || !grant.email) {
    return failed(problem ?? 'failed', token.userId);
  }
  const replaced = await saveAccount(
    deps,
    token.userId,
    { ...grant, refreshToken: grant.refreshToken, email: grant.email },
    { now, actorType: 'user', via: 'settings', requestId },
  );
  if (replaced && replaced !== grant.refreshToken) await mail.google.revoke(replaced);
  return 'done';
}

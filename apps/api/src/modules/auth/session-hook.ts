import type { FastifyInstance } from 'fastify';
import type { AppDeps } from '../../context';
import { isTokenShaped, SESSION_COOKIE } from '../../cookies';
import { authDurations, clock } from './clock';
import { findLiveSession, touchSession } from './sessions';
import { findUserById } from './users';

/** Attaches the signed-in session to API requests that carry a valid session cookie. */
export function registerSessionHook(app: FastifyInstance, deps: AppDeps): void {
  const durations = authDurations(deps.config.settings);
  app.addHook('onRequest', async (request) => {
    if (!request.url.startsWith('/api/')) return;
    const token = request.cookies[SESSION_COOKIE];
    if (!isTokenShaped(token)) return;
    const now = clock(deps)();
    const session = await findLiveSession(deps.db, token, now);
    if (!session) return;
    // An opened test profile (ADR 0031) counts only for the administrator, and only while it is
    // still an active test profile.
    const admin = session.role === 'owner' && !session.isTest;
    const acting =
      admin && session.actingUserId ? await findUserById(deps.db, session.actingUserId) : null;
    const actingId = acting?.isTest && acting.status === 'active' ? acting.id : null;
    request.session = {
      id: session.id,
      userId: actingId ?? session.userId,
      realUserId: session.userId,
      authMethod: session.authMethod as 'passkey' | 'password_totp' | 'password_recovery',
      reauthenticatedAt: session.reauthenticatedAt,
      createdAt: session.createdAt,
    };
    if (now.getTime() - session.lastSeenAt.getTime() > durations.touchMs) {
      await touchSession(deps.db, session.id, now, durations.idleMs);
    }
  });
}

import type { FastifyRequest } from 'fastify';
import type { AppDeps } from '../../context';
import { HttpError } from '../../errors';
import type { SessionContext } from '../../request-context';
import { authDurations, clock } from './clock';
import { findUserById } from './users';

export function requireSession(request: FastifyRequest): SessionContext {
  if (!request.session) throw new HttpError(401, 'unauthenticated');
  return request.session;
}

/** Sensitive actions need a sign-in or re-authentication younger than the configured window. */
export function requireRecentAuth(request: FastifyRequest, deps: AppDeps): SessionContext {
  const session = requireSession(request);
  const age = clock(deps)().getTime() - session.reauthenticatedAt.getTime();
  if (age > authDurations(deps.config.settings).reauthMs) {
    throw new HttpError(403, 'reauth_required');
  }
  return session;
}

export function reauthUntil(session: SessionContext, deps: AppDeps): string {
  const until = session.reauthenticatedAt.getTime() + authDurations(deps.config.settings).reauthMs;
  return new Date(until).toISOString();
}

/** A test profile (ADR 0031) never links a mailbox nor sends a mail: only simulated sends. */
export async function isTestProfile(deps: AppDeps, userId: string): Promise<boolean> {
  return (await findUserById(deps.db, userId))?.isTest ?? false;
}

export async function refuseTestProfile(deps: AppDeps, userId: string): Promise<void> {
  if (await isTestProfile(deps, userId)) throw new HttpError(403, 'test_profile_simulated');
}

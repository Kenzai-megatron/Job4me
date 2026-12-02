import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import {
  adminCreateTestUserRequestSchema,
  adminDeleteTestUserRequestSchema,
  adminUserIdParamsSchema,
  adminUsersResponseSchema,
  type AdminUser,
} from '@job4me/contracts';
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  recordAudit,
  schema,
  withUser,
} from '@job4me/db';
import { availableConnectors } from '@job4me/collect';
import { storagePath } from '@job4me/imports';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { AppDeps } from '../../context';
import { HttpError } from '../../errors';
import { requireRecentAuth, requireSession } from '../auth/guards';
import { findUserById } from '../auth/users';
import { clock } from '../auth/clock';
import { createPass, plannedSources, queuePass } from '../collect/passes';

// The admin space (phase 8 plan; ADR 0031). Mehdi's account, the administrator, lists the accounts
// of this machine and creates or deletes test profiles: accounts marked `is_test`, with an address
// in example.org and no means of sign-in. His own account is still born by the command line
// (ADR 0003) and deleted by it (ADR 0029). Every route checks the role on the server.

/** The administrator: an active owner that is not itself a test profile. */
export async function requireAdmin(request: FastifyRequest, deps: AppDeps) {
  const session = requireSession(request);
  const user = await findUserById(deps.db, session.realUserId);
  if (!user || user.role !== 'owner' || user.isTest || user.status !== 'active') {
    throw new HttpError(403, 'admin_required');
  }
  return { session, user };
}

/** A test profile of this machine, or a 404: the admin never reaches another kind of account. */
export async function findTestProfile(deps: AppDeps, id: string) {
  const user = await findUserById(deps.db, id);
  if (!user) throw new HttpError(404, 'not_found');
  if (!user.isTest) throw new HttpError(403, 'not_a_test_profile');
  return user;
}

/** A fictitious address, never a real third party (CLAUDE.md). */
function testAddress(): string {
  return `test-${randomBytes(6).toString('hex')}@example.org`;
}

export function adminRoutes(deps: AppDeps): FastifyPluginAsyncZod {
  const { settings } = deps.config;
  const now = clock(deps);
  return async (app) => {
    app.get(
      '/api/admin/users',
      { schema: { response: { 200: adminUsersResponseSchema } } },
      async (request) => {
        const { user: admin } = await requireAdmin(request, deps);
        const users = await deps.db
          .select()
          .from(schema.users)
          .orderBy(desc(schema.users.isTest), asc(schema.users.createdAt));
        const listed: AdminUser[] = [];
        for (const user of users) {
          // The offers and passes of each account stay behind its own row level security.
          const figures = await withUser(deps.db, user.id, async (tx) => {
            const [offers] = await tx
              .select({ value: count() })
              .from(schema.jobOffers)
              .where(eq(schema.jobOffers.userId, user.id));
            const [pass] = await tx
              .select({ at: schema.collectionPasses.finishedAt })
              .from(schema.collectionPasses)
              .where(
                and(
                  eq(schema.collectionPasses.userId, user.id),
                  isNotNull(schema.collectionPasses.finishedAt),
                ),
              )
              .orderBy(desc(schema.collectionPasses.finishedAt))
              .limit(1);
            return { offers: offers?.value ?? 0, lastPassAt: pass?.at ?? null };
          });
          listed.push({
            id: user.id,
            displayName: user.displayName,
            email: user.email,
            isTest: user.isTest,
            isSelf: user.id === admin.id,
            createdAt: user.createdAt.toISOString(),
            offers: figures.offers,
            lastPassAt: figures.lastPassAt ? figures.lastPassAt.toISOString() : null,
          });
        }
        return { users: listed };
      },
    );

    app.post(
      '/api/admin/users',
      { schema: { body: adminCreateTestUserRequestSchema } },
      async (request, reply) => {
        const { user: admin } = await requireAdmin(request, deps);
        requireRecentAuth(request, deps);
        const created = await deps.db.transaction(async (tx) => {
          const [user] = await tx
            .insert(schema.users)
            .values({
              email: testAddress(),
              displayName: request.body.displayName,
              role: 'member',
              isTest: true,
              webauthnUserHandle: randomBytes(32),
              passwordHash: null,
              passwordFallbackEnabled: false,
            })
            .returning({ id: schema.users.id });
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: admin.id,
            action: 'admin.test_profile_created',
            outcome: 'success',
            targetType: 'user',
            targetId: user!.id,
            requestId: request.id,
            metadata: {},
          });
          return user!;
        });
        return reply.status(201).send({ id: created.id });
      },
    );

    // « Ouvrir ce profil » (ADR 0031): the session works for the test profile until « Revenir ».
    app.post(
      '/api/admin/users/:id/open',
      { schema: { params: adminUserIdParamsSchema } },
      async (request, reply) => {
        const { session, user: admin } = await requireAdmin(request, deps);
        requireRecentAuth(request, deps);
        const profile = await findTestProfile(deps, request.params.id);
        await deps.db.transaction(async (tx) => {
          await tx
            .update(schema.sessions)
            .set({ actingUserId: profile.id })
            .where(eq(schema.sessions.id, session.id));
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: admin.id,
            action: 'admin.test_profile_opened',
            outcome: 'success',
            targetType: 'user',
            targetId: profile.id,
            requestId: request.id,
            metadata: {},
          });
        });
        return reply.status(204).send();
      },
    );

    app.post('/api/admin/session/close', async (request, reply) => {
      const { session, user: admin } = await requireAdmin(request, deps);
      if (session.userId === session.realUserId) return reply.status(204).send();
      await deps.db.transaction(async (tx) => {
        await tx
          .update(schema.sessions)
          .set({ actingUserId: null })
          .where(eq(schema.sessions.id, session.id));
        await recordAudit(tx, {
          actorType: 'user',
          actorUserId: admin.id,
          action: 'admin.test_profile_closed',
          outcome: 'success',
          targetType: 'user',
          targetId: session.userId,
          requestId: request.id,
          metadata: {},
        });
      });
      return reply.status(204).send();
    });

    // « Lancer une collecte » (ADR 0031): test profiles have no morning pass; one at a time.
    app.post(
      '/api/admin/users/:id/collect',
      { schema: { params: adminUserIdParamsSchema } },
      async (request, reply) => {
        await requireAdmin(request, deps);
        const profile = await findTestProfile(deps, request.params.id);
        if (!deps.queue) throw new HttpError(503, 'internal_error');
        const tests = await deps.db
          .select({ id: schema.users.id })
          .from(schema.users)
          .where(eq(schema.users.isTest, true));
        const since = new Date(now().getTime() - settings.collect.staleAfterMs);
        for (const { id } of tests) {
          const [pending] = await withUser(deps.db, id, (tx) =>
            tx
              .select({ id: schema.collectionPasses.id })
              .from(schema.collectionPasses)
              .where(
                and(
                  eq(schema.collectionPasses.userId, id),
                  inArray(schema.collectionPasses.status, ['queued', 'running']),
                  gte(schema.collectionPasses.createdAt, since),
                ),
              )
              .limit(1),
          );
          if (pending) throw new HttpError(409, 'test_collect_busy');
        }
        const sources = plannedSources(deps.connectors ?? availableConnectors(settings));
        const { pass } = await withUser(deps.db, profile.id, (tx) =>
          createPass(tx, settings, {
            userId: profile.id,
            trigger: 'manual',
            sources,
            actor: 'user',
            requestId: request.id,
          }),
        );
        await queuePass(deps.queue, profile.id, pass.id);
        return reply.status(202).send({ passId: pass.id });
      },
    );

    app.delete(
      '/api/admin/users/:id',
      { schema: { params: adminUserIdParamsSchema, body: adminDeleteTestUserRequestSchema } },
      async (request, reply) => {
        const { user: admin } = await requireAdmin(request, deps);
        requireRecentAuth(request, deps);
        const profile = await findTestProfile(deps, request.params.id);
        if (request.body.confirmName.trim() !== profile.displayName) {
          throw new HttpError(400, 'confirmation_mismatch');
        }
        const uploads = await withUser(deps.db, profile.id, (tx) =>
          tx
            .select({ key: schema.uploads.storageKey })
            .from(schema.uploads)
            .where(eq(schema.uploads.userId, profile.id)),
        );
        for (const { key } of uploads) {
          await rm(storagePath(deps.imports.filesDir, key), { force: true });
        }
        await deps.db.transaction(async (tx) => {
          await tx.delete(schema.users).where(eq(schema.users.id, profile.id));
          await recordAudit(tx, {
            actorType: 'user',
            actorUserId: admin.id,
            action: 'admin.test_profile_deleted',
            outcome: 'success',
            targetType: 'user',
            targetId: profile.id,
            requestId: request.id,
            metadata: { files: uploads.length },
          });
        });
        return reply.status(204).send();
      },
    );
  };
}

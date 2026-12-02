import type { Connector } from '@job4me/collect';
import { and, eq, schema } from '@job4me/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './testing/app';
import { signedInBrowser } from './testing/session';

// The admin space (phase 8 plan, sections 3 and 11; ADR 0031): the administrator lists the
// accounts, creates and deletes test profiles; nobody else reaches it, and nothing but a test
// profile is ever deleted from it.

let ctx: Awaited<ReturnType<typeof createTestApp>>;
let now: Date | null = null;
const queued: Array<{ name: string; data: Record<string, unknown> }> = [];

/** A source of this machine that never runs: the worker is not part of these tests. */
const alpha: Connector = {
  name: 'alpha',
  access: 'api',
  family: 'keywords',
  keywordLevel: 'full',
  personalUseOnly: false,
  titleFilter: false,
  hosts: ['api.example.org'],
  secrets: [],
  run: () => Promise.resolve(),
};

beforeAll(async () => {
  ctx = await createTestApp({
    now: () => now ?? new Date(),
    queue: {
      send: (name, data) => {
        queued.push({ name, data });
        return Promise.resolve('job');
      },
    },
    connectors: [alpha],
  });
});

afterAll(async () => {
  await ctx?.close();
});

/** A signed-in account turned into an ordinary member. */
async function member(label: string) {
  const signed = await signedInBrowser(ctx, label);
  await ctx.deps.db
    .update(schema.users)
    .set({ role: 'member' })
    .where(eq(schema.users.id, signed.userId));
  return signed;
}

async function createProfile(browser: Awaited<ReturnType<typeof signedInBrowser>>['browser']) {
  const created = await browser.post('/api/admin/users', { displayName: 'Test Comptable' });
  expect(created.statusCode).toBe(201);
  return created.json<{ id: string }>().id;
}

describe('admin space', () => {
  it('is closed to anyone but the administrator', async () => {
    const { browser } = await member('admin-member');
    for (const response of [
      await browser.get('/api/admin/users'),
      await browser.post('/api/admin/users', { displayName: 'Test' }),
    ]) {
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({ error: 'admin_required' });
    }
    expect((await ctx.app.inject({ method: 'GET', url: '/api/admin/users' })).statusCode).toBe(401);
    const state = (await browser.get('/api/auth/session')).json<{ user: { isAdmin: boolean } }>();
    expect(state.user.isAdmin).toBe(false);
  });

  it('creates a test profile in example.org, without any means of sign-in, and lists it', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'admin-create');
    const state = (await browser.get('/api/auth/session')).json<{ user: { isAdmin: boolean } }>();
    expect(state.user.isAdmin).toBe(true);
    const id = await createProfile(browser);

    const [profile] = await ctx.deps.db.select().from(schema.users).where(eq(schema.users.id, id));
    expect(profile).toMatchObject({ role: 'member', isTest: true, passwordHash: null });
    expect(profile!.email).toMatch(/^test-[0-9a-f]{12}@example\.org$/);

    const list = (await browser.get('/api/admin/users')).json<{
      users: Array<{ id: string; isTest: boolean; isSelf: boolean; offers: number }>;
    }>();
    expect(list.users.find((user) => user.id === id)).toMatchObject({
      isTest: true,
      isSelf: false,
      offers: 0,
    });
    expect(list.users.find((user) => user.id === userId)).toMatchObject({ isSelf: true });

    const audit = await ctx.deps.db
      .select()
      .from(schema.auditLog)
      .where(
        and(
          eq(schema.auditLog.action, 'admin.test_profile_created'),
          eq(schema.auditLog.targetId, id),
        ),
      );
    expect(audit).toHaveLength(1);
    expect(audit[0]!.actorUserId).toBe(userId);
  });

  it('deletes a test profile once its name is typed again, never another account', async () => {
    const { browser } = await signedInBrowser(ctx, 'admin-delete');
    const id = await createProfile(browser);

    const wrong = await browser.send('DELETE', `/api/admin/users/${id}`, { confirmName: 'Autre' });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.json()).toMatchObject({ error: 'confirmation_mismatch' });

    const other = await signedInBrowser(ctx, 'admin-other-real');
    const real = await browser.send('DELETE', `/api/admin/users/${other.userId}`, {
      confirmName: 'admin-other-real',
    });
    expect(real.statusCode).toBe(403);
    expect(real.json()).toMatchObject({ error: 'not_a_test_profile' });

    const done = await browser.send('DELETE', `/api/admin/users/${id}`, {
      confirmName: 'Test Comptable',
    });
    expect(done.statusCode).toBe(204);
    expect(
      await ctx.deps.db.select().from(schema.users).where(eq(schema.users.id, id)),
    ).toHaveLength(0);
  });

  it('needs a fresh check to create or delete', async () => {
    const { browser } = await signedInBrowser(ctx, 'admin-stale');
    const id = await createProfile(browser);
    now = new Date(
      Date.now() + (ctx.deps.config.settings.auth.session.reauthWindowMinutes + 1) * 60_000,
    );
    try {
      for (const response of [
        await browser.post('/api/admin/users', { displayName: 'Test' }),
        await browser.send('DELETE', `/api/admin/users/${id}`, { confirmName: 'Test Comptable' }),
      ]) {
        expect(response.statusCode).toBe(403);
        expect(response.json()).toMatchObject({ error: 'reauth_required' });
      }
    } finally {
      now = null;
    }
  });

  it('refuses a test profile with the owner role in the database', async () => {
    const { userId } = await signedInBrowser(ctx, 'admin-constraint');
    await expect(
      ctx.deps.db.update(schema.users).set({ isTest: true }).where(eq(schema.users.id, userId)),
    ).rejects.toThrow();
  });

  it("opens a test profile: data pages work for it, security pages stay the administrator's", async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'admin-open');
    const identity = (fullName: string, email: string) => ({
      fullName,
      email,
      phone: '+32 470 00 00 00',
      commune: 'Ixelles',
      drivingLicences: [],
      transport: [],
    });
    expect(
      (
        await browser.send(
          'PUT',
          '/api/profile/identity',
          identity('Personne Réelle', 'reelle@example.org'),
        )
      ).statusCode,
    ).toBe(200);
    const id = await createProfile(browser);

    expect((await browser.post(`/api/admin/users/${id}/open`)).statusCode).toBe(204);
    const state = (await browser.get('/api/auth/session')).json<{
      user: { displayName: string; isAdmin: boolean };
      acting: { id: string; displayName: string };
    }>();
    expect(state.acting).toEqual({ id, displayName: 'Test Comptable' });
    expect(state.user).toMatchObject({ displayName: 'admin-open', isAdmin: true });

    // The opened profile sees none of the real account's data, and writes its own.
    const opened = (await browser.get('/api/profile/identity')).json<{ fullName: string }>();
    expect(opened.fullName).not.toBe('Personne Réelle');
    expect(
      (
        await browser.send(
          'PUT',
          '/api/profile/identity',
          identity('Profil Fictif', 'fictif@example.org'),
        )
      ).statusCode,
    ).toBe(200);
    // Sessions and passkeys stay those of the administrator.
    expect((await browser.get('/api/auth/sessions')).statusCode).toBe(200);

    expect((await browser.post('/api/admin/session/close')).statusCode).toBe(204);
    expect((await browser.get('/api/auth/session')).json()).not.toHaveProperty('acting');
    const back = (await browser.get('/api/profile/identity')).json<{ fullName: string }>();
    expect(back.fullName).toBe('Personne Réelle');

    const audit = await ctx.deps.db
      .select({ action: schema.auditLog.action, actor: schema.auditLog.actorUserId })
      .from(schema.auditLog)
      .where(eq(schema.auditLog.targetId, id));
    expect(audit.map((row) => row.action)).toEqual(
      expect.arrayContaining(['admin.test_profile_opened', 'admin.test_profile_closed']),
    );
    expect(audit.every((row) => row.actor === userId)).toBe(true);
  });

  it('never opens a real account, and needs a fresh check to open', async () => {
    const { browser } = await signedInBrowser(ctx, 'admin-open-real');
    const other = await signedInBrowser(ctx, 'admin-open-other');
    const real = await browser.post(`/api/admin/users/${other.userId}/open`);
    expect(real.statusCode).toBe(403);
    expect(real.json()).toMatchObject({ error: 'not_a_test_profile' });

    const id = await createProfile(browser);
    now = new Date(
      Date.now() + (ctx.deps.config.settings.auth.session.reauthWindowMinutes + 1) * 60_000,
    );
    try {
      const stale = await browser.post(`/api/admin/users/${id}/open`);
      expect(stale.statusCode).toBe(403);
      expect(stale.json()).toMatchObject({ error: 'reauth_required' });
    } finally {
      now = null;
    }
  });

  it('falls back to the own account once the opened profile is deleted', async () => {
    const { browser } = await signedInBrowser(ctx, 'admin-open-deleted');
    const id = await createProfile(browser);
    expect((await browser.post(`/api/admin/users/${id}/open`)).statusCode).toBe(204);
    expect(
      (await browser.send('DELETE', `/api/admin/users/${id}`, { confirmName: 'Test Comptable' }))
        .statusCode,
    ).toBe(204);
    expect((await browser.get('/api/auth/session')).json()).not.toHaveProperty('acting');
  });

  it('collects a test profile on request, one at a time, never a real account', async () => {
    const { browser, userId } = await signedInBrowser(ctx, 'admin-collect');
    const first = await createProfile(browser);
    const second = await createProfile(browser);

    const real = await browser.post(`/api/admin/users/${userId}/collect`);
    expect(real.statusCode).toBe(403);
    expect(real.json()).toMatchObject({ error: 'not_a_test_profile' });

    const before = queued.length;
    const started = await browser.post(`/api/admin/users/${first}/collect`);
    expect(started.statusCode).toBe(202);
    expect(queued.slice(before)).toEqual([
      expect.objectContaining({
        data: { userId: first, passId: started.json<{ passId: string }>().passId },
      }),
    ]);

    for (const id of [first, second]) {
      const busy = await browser.post(`/api/admin/users/${id}/collect`);
      expect(busy.statusCode).toBe(409);
      expect(busy.json()).toMatchObject({ error: 'test_collect_busy' });
    }
    expect(queued.length).toBe(before + 1);
  });

  it('never links a mailbox nor sends a test mail from an opened test profile', async () => {
    const { browser } = await signedInBrowser(ctx, 'admin-mail');
    const id = await createProfile(browser);
    expect((await browser.post(`/api/admin/users/${id}/open`)).statusCode).toBe(204);
    for (const response of [
      await browser.post('/api/mail-account/link', {}),
      await browser.post('/api/mail-account/test'),
    ]) {
      expect(response.statusCode).toBe(403);
      expect(response.json()).toMatchObject({ error: 'test_profile_simulated' });
    }
  });
});

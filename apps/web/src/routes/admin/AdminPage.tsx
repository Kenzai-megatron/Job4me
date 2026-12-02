import type { AdminUser } from '@job4me/contracts';
import { formatDate } from '@job4me/i18n';
import { Alert, Badge, Button, Card, Dialog, TextField } from '@job4me/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { adminUsersQuery } from '../../api/admin';
import { api } from '../../api/client';
import { sessionQuery } from '../../api/queries';
import { errorMessage } from '../../components/errors';
import { useWithReauth } from '../../components/ReauthProvider';

/**
 * The admin space (phase 8 plan, section 9; ADR 0031): the accounts of this machine, and the
 * test profiles Mehdi creates, opens, collects and deletes. The server checks every action.
 */
export function AdminPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const withReauth = useWithReauth();
  const session = useQuery(sessionQuery);
  const users = useQuery(adminUsersQuery);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<AdminUser | null>(null);
  const [typed, setTyped] = useState('');
  const acting = session.data?.acting ?? null;

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(false);
    }
  };

  /**
   * Reads the list again after a change. A first reading still on its way predates the change,
   * and an invalidation alone would only wait for it: it is cancelled first.
   */
  const reload = async () => {
    await queryClient.cancelQueries({ queryKey: adminUsersQuery.queryKey });
    await queryClient.invalidateQueries({ queryKey: adminUsersQuery.queryKey });
  };

  const create = (event: FormEvent) => {
    event.preventDefault();
    const displayName = name.trim();
    if (!displayName) return;
    void run(async () => {
      await withReauth(() => api.post('/api/admin/users', { displayName }));
      setName('');
      setNotice(t('admin.created', { name: displayName }));
      await reload();
    });
  };

  const open = (user: AdminUser) =>
    void run(async () => {
      await withReauth(() => api.post(`/api/admin/users/${user.id}/open`));
      // Every page now works for the opened profile: nothing of the previous account stays.
      await queryClient.resetQueries();
      await navigate({ to: '/profile' });
    });

  const collect = (user: AdminUser) =>
    void run(async () => {
      await api.post(`/api/admin/users/${user.id}/collect`);
      setNotice(t('admin.collectStarted', { name: user.displayName }));
      await reload();
    });

  const remove = () => {
    const user = deleting;
    if (!user) return;
    const confirmName = typed;
    setDeleting(null);
    setTyped('');
    void run(async () => {
      await withReauth(() => api.delete(`/api/admin/users/${user.id}`, { confirmName }));
      setNotice(t('admin.deleted', { name: user.displayName }));
      // The opened profile gone, the session is back on the own account.
      if (acting?.id === user.id) await queryClient.resetQueries();
      else await reload();
    });
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{t('admin.title')}</h1>
        <p className="text-muted">{t('admin.intro')}</p>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? (
        <p role="status" className="text-sm font-medium">
          {notice}
        </p>
      ) : null}

      <Card aria-labelledby="admin-create-title">
        <form onSubmit={create} className="flex flex-col gap-3">
          <h2 id="admin-create-title" className="text-lg font-semibold">
            {t('admin.createTitle')}
          </h2>
          <TextField
            label={t('admin.nameLabel')}
            hint={t('admin.nameHint')}
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
          />
          <div>
            <Button type="submit" loading={busy} disabled={!name.trim()}>
              {t('admin.create')}
            </Button>
          </div>
        </form>
      </Card>

      <section aria-labelledby="admin-list-title" className="flex flex-col gap-3">
        <h2 id="admin-list-title" className="text-lg font-semibold">
          {t('admin.listTitle')}
        </h2>
        {users.isError ? <Alert tone="error">{errorMessage(t, users.error)}</Alert> : null}
        {users.isPending ? <p className="text-muted">{t('common.loading')}</p> : null}
        <ul className="flex flex-col gap-3">
          {users.data?.users.map((user) => (
            <li key={user.id}>
              <Card as="article" className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold">{user.displayName}</h3>
                  {user.isSelf ? <Badge>{t('admin.self')}</Badge> : null}
                  {user.isTest ? <Badge>{t('admin.test')}</Badge> : null}
                  {acting?.id === user.id ? <Badge tone="accent">{t('admin.opened')}</Badge> : null}
                </div>
                <p className="text-sm text-muted">
                  {t('admin.offers', { count: user.offers })}
                  {' · '}
                  {user.lastPassAt
                    ? t('admin.lastPass', { date: formatDate(user.lastPassAt) })
                    : t('admin.neverCollected')}
                </p>
                {user.isTest ? (
                  <div className="flex flex-wrap gap-3">
                    <Button onClick={() => open(user)} disabled={busy || acting?.id === user.id}>
                      {t('admin.open')}
                    </Button>
                    <Button variant="secondary" onClick={() => collect(user)} disabled={busy}>
                      {t('admin.collect')}
                    </Button>
                    <Button
                      variant="danger"
                      onClick={() => {
                        setTyped('');
                        setDeleting(user);
                      }}
                      disabled={busy}
                    >
                      {t('admin.delete')}
                    </Button>
                  </div>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      </section>

      <Dialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={t('admin.deleteTitle', { name: deleting?.displayName ?? '' })}
      >
        <p className="text-sm">{t('admin.deleteBody')}</p>
        <TextField
          label={t('admin.deleteConfirmLabel')}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          autoComplete="off"
        />
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => setDeleting(null)}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            onClick={remove}
            disabled={typed.trim() !== (deleting?.displayName ?? '')}
          >
            {t('admin.deleteConfirm')}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

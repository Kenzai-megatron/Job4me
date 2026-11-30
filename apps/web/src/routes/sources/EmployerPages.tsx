import type { CollectionPass, EmployerPage } from '@job4me/contracts';
import { formatDateTime, formatNumber } from '@job4me/i18n';
import { Alert, Badge, Button, Card, CheckboxField, Dialog, TextField } from '@job4me/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../api/client';
import { employerPagesQuery, latestTestQuery } from '../../api/collect';
import { errorMessage } from '../../components/errors';

/** What the last pass or test found at a page. */
function PageStatus({ page }: { page: EmployerPage }) {
  const { t } = useTranslation();
  if (page.checkedAt === null || page.status === null) {
    return <p className="text-sm text-muted">{t('sources.employerPages.never')}</p>;
  }
  const date = formatDateTime(page.checkedAt);
  if (page.status === 'ok') {
    return (
      <p className="text-sm text-muted">
        {t('sources.employerPages.status.ok', {
          count: page.found ?? 0,
          found: formatNumber(page.found ?? 0),
          read: formatNumber(page.read ?? 0),
          date,
        })}
      </p>
    );
  }
  return (
    <p className="text-sm font-semibold text-danger">
      {t(`sources.employerPages.status.${page.status}`, { date })}
    </p>
  );
}

function PageItem({ page, onTested }: { page: EmployerPage; onTested: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: employerPagesQuery.queryKey });

  const act = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await refresh();
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium break-words">{page.name}</span>
        <Badge>{t(`sources.employerPages.ats.${page.ats}`)}</Badge>
      </div>
      <a
        href={page.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-sm break-all text-accent underline"
      >
        {t('sources.employerPages.open')}
      </a>
      <PageStatus page={page} />
      <div className="flex flex-wrap items-center gap-3">
        <CheckboxField
          label={t('sources.employerPages.enabled')}
          checked={page.enabled}
          disabled={busy}
          onChange={(event) =>
            void act(() =>
              api.patch(`/api/employer-pages/${page.id}`, { enabled: event.target.checked }),
            )
          }
        />
        <Button
          variant="secondary"
          loading={busy}
          onClick={() =>
            void act(async () => {
              const pass = await api.post<CollectionPass>(`/api/employer-pages/${page.id}/test`);
              queryClient.setQueryData(latestTestQuery.queryKey, { pass });
              onTested();
            })
          }
        >
          {t('sources.employerPages.test')}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => setConfirming(true)}>
          {t('sources.employerPages.remove')}
        </Button>
      </div>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t('sources.employerPages.removeConfirm', { name: page.name })}
      >
        <div className="flex flex-wrap gap-3">
          <Button
            onClick={() => {
              setConfirming(false);
              void act(() => api.delete(`/api/employer-pages/${page.id}`));
            }}
          >
            {t('sources.employerPages.remove')}
          </Button>
          <Button variant="secondary" onClick={() => setConfirming(false)}>
            {t('common.cancel')}
          </Button>
        </div>
      </Dialog>
    </li>
  );
}

/** The career pages Mehdi follows (ADR 0028): add one by its address, test, switch, remove. */
export function EmployerPagesCard() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const pages = useQuery(employerPagesQuery);
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // The API tests a page as soon as it is added: the test's progress shows on this screen.
  const followTest = () =>
    void queryClient.invalidateQueries({ queryKey: latestTestQuery.queryKey, exact: true });

  const add = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.post<EmployerPage>('/api/employer-pages', {
        url,
        ...(name.trim() === '' ? {} : { name: name.trim() }),
      });
      setUrl('');
      setName('');
      setNotice(t('sources.employerPages.added'));
      await queryClient.invalidateQueries({ queryKey: employerPagesQuery.queryKey });
      followTest();
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(false);
    }
  };

  const data = pages.data;
  return (
    <Card aria-labelledby="employer-pages-title">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="employer-pages-title" className="text-lg font-semibold">
            {t('sources.employerPages.title')}
          </h2>
          <p className="text-sm text-muted">{t('sources.employerPages.intro')}</p>
        </div>
        <form className="flex flex-col gap-3" onSubmit={(event) => void add(event)}>
          <TextField
            label={t('sources.employerPages.url')}
            hint={t('sources.employerPages.urlHint')}
            type="url"
            inputMode="url"
            required
            maxLength={500}
            value={url}
            onChange={(event) => setUrl(event.target.value)}
          />
          <TextField
            label={t('sources.employerPages.name')}
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <div>
            <Button type="submit" loading={busy}>
              {t('sources.employerPages.add')}
            </Button>
          </div>
        </form>
        {error ? <Alert tone="error">{error}</Alert> : null}
        {notice ? (
          <p role="status" className="text-sm">
            {notice}
          </p>
        ) : null}
        {pages.isError ? <Alert tone="error">{errorMessage(t, pages.error)}</Alert> : null}
        {data ? (
          <p className="text-sm text-muted">
            {t('sources.employerPages.count', { count: data.pages.length, max: data.max })}
          </p>
        ) : null}
        {data && data.pages.length === 0 ? (
          <p className="text-sm text-muted">{t('sources.employerPages.empty')}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {data?.pages.map((page) => (
              <PageItem key={page.id} page={page} onTested={followTest} />
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

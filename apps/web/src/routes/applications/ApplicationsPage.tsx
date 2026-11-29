import { type ApplicationStatus, applicationStatuses } from '@job4me/contracts';
import { formatDateTime } from '@job4me/i18n';
import { Alert, Card, Spinner } from '@job4me/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { applicationsQuery } from '../../api/applications';
import { errorMessage } from '../../components/errors';

/**
 * Applications (phase 5 plan, section 6): every application by status, from « à examiner » to
 * « archivée ». An application starts from a dossier.
 */
export function ApplicationsPage() {
  const { t } = useTranslation();
  const list = useQuery(applicationsQuery());
  const items = list.data?.applications ?? [];
  const byStatus = new Map<ApplicationStatus, typeof items>();
  for (const item of items) byStatus.set(item.status, [...(byStatus.get(item.status) ?? []), item]);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{t('applications.title')}</h1>
        <p className="text-muted">{t('applications.intro')}</p>
      </div>
      {list.isPending ? (
        <p role="status" className="flex items-center gap-2 text-muted">
          <Spinner />
          {t('common.loading')}
        </p>
      ) : null}
      {list.isError ? <Alert tone="error">{errorMessage(t, list.error)}</Alert> : null}
      {list.isSuccess && items.length === 0 ? (
        <Card>
          <p className="text-sm">{t('applications.empty')}</p>
        </Card>
      ) : null}
      {applicationStatuses
        .filter((status) => byStatus.has(status))
        .map((status) => (
          <Card key={status} aria-labelledby={`applications-${status}`}>
            <div className="flex flex-col gap-3">
              <h2 id={`applications-${status}`} className="text-lg font-semibold">
                {t('applications.group', {
                  status: t(`applications.statuses.${status}`),
                  count: byStatus.get(status)?.length ?? 0,
                })}
              </h2>
              <ul className="flex flex-col divide-y divide-line">
                {(byStatus.get(status) ?? []).map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 py-3"
                  >
                    <div className="flex flex-col gap-1">
                      <span className="font-semibold">{item.offerTitle}</span>
                      <span className="text-sm text-muted">
                        {[
                          item.offerCompany,
                          t(`applications.channels.${item.channel}`),
                          formatDateTime(item.updatedAt),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </span>
                    </div>
                    <Link
                      to="/applications/$applicationId"
                      params={{ applicationId: item.id }}
                      aria-label={t('applications.openLabel', { title: item.offerTitle })}
                      className="inline-flex min-h-11 items-center rounded-md px-4 font-semibold text-accent hover:bg-accent-soft"
                    >
                      {t('applications.open')}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </Card>
        ))}
    </div>
  );
}

import type { WeeklySummary } from '@job4me/contracts';
import { formatDateTime } from '@job4me/i18n';
import { Alert, Card } from '@job4me/ui';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { usageQuery } from '../api/plans';
import { summaryQuery } from '../api/summary';
import { errorMessage } from '../components/errors';

const TO_DO = [
  'replies',
  'awaitingApproval',
  'toVerify',
  'followUps',
  'readyBySite',
  'toReview',
] as const;
const WEEK = ['topOffers', 'sent', 'replies', 'interviews', 'offers'] as const;

/**
 * The summary of the week on the home page (phase 5 plan, section 6; ADR 0025): what waits for
 * Mehdi, what is scheduled, the quotas left (ADR 0026), and what the week brought.
 */
export function WeekSummary() {
  const { t } = useTranslation();
  const query = useQuery(summaryQuery);
  const usage = useQuery(usageQuery);
  const summary: WeeklySummary | undefined = query.data;
  const waiting = summary ? TO_DO.filter((key) => summary.toDo[key] > 0) : [];

  return (
    <Card aria-labelledby="home-week-title">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="home-week-title" className="text-lg font-semibold">
            {t('summary.title')}
          </h2>
          <p className="text-sm text-muted">{t('summary.intro')}</p>
        </div>
        {query.isError ? <Alert tone="error">{errorMessage(t, query.error)}</Alert> : null}
        {summary ? (
          <>
            {summary.stopped ? <Alert tone="error">{t('summary.stopped')}</Alert> : null}
            {summary.suspended && !summary.stopped ? (
              <Alert tone="error">{t('summary.suspended')}</Alert>
            ) : null}
            <section aria-labelledby="home-todo-title" className="flex flex-col gap-1">
              <h3 id="home-todo-title" className="font-semibold">
                {t('summary.toDoTitle')}
              </h3>
              {waiting.length === 0 ? (
                <p className="text-sm">{t('summary.nothingToDo')}</p>
              ) : (
                <ul className="grid gap-2 sm:grid-cols-2">
                  {waiting.map((key) => (
                    <li
                      key={key}
                      className="rounded-lg border border-line bg-accent-soft px-3 py-2 text-sm font-medium"
                    >
                      {t(`summary.toDo.${key}`, { count: summary.toDo[key] })}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section aria-labelledby="home-scheduled-title" className="flex flex-col gap-1">
              <h3 id="home-scheduled-title" className="font-semibold">
                {t('summary.scheduledTitle')}
              </h3>
              {summary.scheduled.length === 0 ? (
                <p className="text-sm">{t('summary.noScheduled')}</p>
              ) : (
                <ul className="flex flex-col gap-1 text-sm">
                  {summary.scheduled.map((item) => (
                    <li key={`${item.kind}-${item.id}`}>
                      <Link
                        to="/applications/$applicationId"
                        params={{ applicationId: item.id }}
                        className="font-medium text-accent underline underline-offset-4"
                      >
                        {t(
                          item.kind === 'mail'
                            ? 'summary.scheduledMail'
                            : 'summary.scheduledFollowUp',
                          { title: item.title, date: formatDateTime(item.at) },
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {usage.data ? (
              <section aria-labelledby="home-quotas-title" className="flex flex-col gap-1">
                <h3 id="home-quotas-title" className="font-semibold">
                  {t('summary.quotasTitle')}
                </h3>
                <p className="text-sm">
                  {usage.data.quotas
                    .map((quota) =>
                      t('summary.quotaItem', {
                        label: t(`subscription.quotas.${quota.kind}`),
                        used: quota.used,
                        limit: quota.limit,
                      }),
                    )
                    .join(' · ')}
                </p>
                <Link
                  to="/settings/subscription"
                  className="self-start text-sm font-medium text-accent underline underline-offset-4"
                >
                  {t('summary.quotasLink')}
                </Link>
              </section>
            ) : null}
            <section aria-labelledby="home-week-numbers-title" className="flex flex-col gap-1">
              <h3 id="home-week-numbers-title" className="font-semibold">
                {t('summary.weekTitle')}
              </h3>
              <p className="text-sm">
                {WEEK.map((key) => t(`summary.week.${key}`, { count: summary.week[key] })).join(
                  ' · ',
                )}
              </p>
            </section>
            <Link
              to="/applications"
              className="self-start font-semibold text-accent underline underline-offset-4"
            >
              {t('summary.toApplications')}
            </Link>
          </>
        ) : null}
      </div>
    </Card>
  );
}

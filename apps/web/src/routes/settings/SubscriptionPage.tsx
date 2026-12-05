import type { Plan, PlanName, SubscriptionView, UsageView } from '@job4me/contracts';
import { formatDate, formatDateTime, formatEuros, formatNumber } from '@job4me/i18n';
import { Alert, Badge, Button, Card, Dialog } from '@job4me/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../api/client';
import { subscriptionQuery, usageCostsQuery, usageQuery } from '../../api/plans';
import { errorMessage } from '../../components/errors';
import { useWithReauth } from '../../components/ReauthProvider';
import { SettingsTabs } from './SettingsTabs';

/** The quotas of the week, each used against its limit (phase 6 plan, section 10). */
export function QuotaList({ usage }: { usage: UsageView }) {
  const { t } = useTranslation();
  return (
    <ul className="flex flex-col gap-3">
      {usage.quotas.map((quota) => {
        const label = t(`subscription.quotas.${quota.kind}`);
        const percent = quota.limit === 0 ? 100 : Math.min(100, (quota.used / quota.limit) * 100);
        return (
          <li key={quota.kind} className="flex flex-col gap-1">
            <div className="flex flex-wrap justify-between gap-x-4 text-sm">
              <span>{label}</span>
              <span className="font-semibold tabular-nums">
                {t('subscription.usage', { used: quota.used, limit: quota.limit })}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={label}
              aria-valuemin={0}
              aria-valuemax={quota.limit}
              aria-valuenow={Math.min(quota.used, quota.limit)}
              className="h-2 overflow-hidden rounded-full bg-line"
            >
              <div
                className={clsx(
                  'h-full rounded-full',
                  quota.used >= quota.limit ? 'bg-danger' : 'bg-accent',
                )}
                style={{ width: `${percent}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Euros of the caps: two decimals, or four below one cent. */
function euros(value: number): string {
  return `${formatNumber(Number(value.toFixed(value > 0 && value < 0.01 ? 4 : 2)))} €`;
}

/** The AI spending against its caps (ADR 0026): the plan's week, every account's month. */
function SpendList({ ai }: { ai: UsageView['ai'] }) {
  const { t } = useTranslation();
  const rows = [
    ['week', t('subscription.aiWeek'), ai.weekEur, ai.weeklyCapEur],
    ['month', t('subscription.aiMonth'), ai.monthEur, ai.monthlyCapEur],
  ] as const;
  return (
    <ul className="flex flex-col gap-3">
      {rows.map(([key, label, spent, cap]) => {
        const percent = cap === 0 ? 100 : Math.min(100, (spent / cap) * 100);
        return (
          <li key={key} className="flex flex-col gap-1">
            <div className="flex flex-wrap justify-between gap-x-4 text-sm">
              <span>{label}</span>
              <span className="font-semibold tabular-nums">
                {t('subscription.usage', { used: euros(spent), limit: euros(cap) })}
              </span>
            </div>
            <div
              role="progressbar"
              aria-label={label}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(percent)}
              className="h-2 overflow-hidden rounded-full bg-line"
            >
              <div
                className={clsx('h-full rounded-full', spent >= cap ? 'bg-danger' : 'bg-accent')}
                style={{ width: `${percent}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** The real cost of the weeks, by usage, and what Basic would have cost (decision D3). */
function CostsCard() {
  const { t } = useTranslation();
  const costs = useQuery(usageCostsQuery);
  const weeks = costs.data?.weeks.filter((week) => week.totalEur > 0 || week.byUsage.length > 0);
  return (
    <Card aria-labelledby="subscription-costs-title">
      <div className="flex flex-col gap-3">
        <h2 id="subscription-costs-title" className="text-lg font-semibold">
          {t('subscription.costsTitle')}
        </h2>
        <p className="text-sm text-muted">{t('subscription.costsIntro')}</p>
        {costs.isError ? <Alert tone="error">{errorMessage(t, costs.error)}</Alert> : null}
        {weeks && weeks.length === 0 ? (
          <p className="text-sm">{t('subscription.costsEmpty')}</p>
        ) : null}
        {weeks && weeks.length > 0 ? (
          <ul className="flex flex-col divide-y divide-line">
            {weeks.map((week) => (
              <li key={week.weekStart} className="flex flex-col gap-1 py-3 text-sm">
                <span className="font-semibold">
                  {t('subscription.costsWeek', {
                    date: formatDate(week.weekStart),
                    amount: euros(week.totalEur),
                    plans: week.plans.map((plan) => t(`subscription.plans.${plan}`)).join(', '),
                  })}
                </span>
                <span className="text-muted">
                  {t('subscription.costsBasic', { amount: euros(week.basicEstimateEur) })}
                </span>
                <span className="text-muted">
                  {week.byUsage
                    .map(
                      (usage) =>
                        `${t(`ai.usages.${usage.usage}`, { defaultValue: usage.usage })} ${euros(usage.eur)}`,
                    )
                    .join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </Card>
  );
}

function PlanCard({
  plan,
  current,
  open,
  onChoose,
}: {
  plan: Plan;
  current: boolean;
  open: boolean;
  onChoose: () => void;
}) {
  const { t } = useTranslation();
  const name = t(`subscription.plans.${plan.name}`);
  const quotas = [
    ['proposed_offer', plan.quotas.proposedOffers],
    ['dossier', plan.quotas.dossiers],
    ['mail', plan.quotas.mails],
    ['ai_scored_offer', plan.quotas.aiScoredOffers],
  ] as const;
  return (
    <Card
      as="article"
      aria-labelledby={`plan-${plan.name}-title`}
      className={clsx('flex flex-col gap-3', current && 'border-accent')}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={`plan-${plan.name}-title`} className="text-lg font-semibold">
          {name}
        </h3>
        {current ? <Badge tone="accent">{t('subscription.inForce')}</Badge> : null}
      </div>
      <p className="font-semibold">
        {t('subscription.price', { price: formatEuros(plan.priceEur) })}
      </p>
      <ul className="flex flex-col gap-1 text-sm">
        {quotas.map(([kind, count]) => (
          <li key={kind}>
            {t(`subscription.quotas.${kind}`)} : {t('subscription.perWeek', { count })}
          </li>
        ))}
        {(['coach', 'roleSuggestions'] as const).map((feature) => (
          <li key={feature}>
            {t(`subscription.features.${feature}`)} :{' '}
            {plan.features[feature] ? t('subscription.included') : t('subscription.notIncluded')}
          </li>
        ))}
        <li className="text-muted">
          {t('subscription.aiCap', { amount: formatEuros(plan.aiWeeklyCapEur) })}
        </li>
      </ul>
      {current || !open ? null : (
        <Button className="self-start" variant="secondary" onClick={onChoose}>
          {t('subscription.switch', { plan: name })}
        </Button>
      )}
    </Card>
  );
}

/**
 * Settings > Abonnement (phase 6 plan, sections 3 and 10; ADR 0026): the plan in force, the week's
 * quotas, the plans, and the change of plan, paid by a simulated payment after a fresh check.
 */
export function SubscriptionPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const withReauth = useWithReauth();
  const subscription = useQuery(subscriptionQuery);
  const usage = useQuery(usageQuery);
  const [choice, setChoice] = useState<PlanName | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const view = subscription.data;
  const current = view?.plans.find((plan) => plan.name === view.plan);

  const change = async (plan: PlanName) => {
    setChoice(null);
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await withReauth(() =>
        api.put<SubscriptionView>('/api/subscription', { plan }),
      );
      queryClient.setQueryData(subscriptionQuery.queryKey, updated);
      setNotice(t('subscription.changed', { plan: t(`subscription.plans.${plan}`) }));
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(false);
      // Every limit follows the plan: the quotas, the sending rules, the summary of the week.
      await queryClient.invalidateQueries({ queryKey: ['plans'] });
      await queryClient.invalidateQueries({ queryKey: ['sending'] });
      await queryClient.invalidateQueries({ queryKey: ['summary'] });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{t('subscription.title')}</h1>
        <p className="text-muted">{t('subscription.intro')}</p>
      </div>
      <SettingsTabs />
      {subscription.isError ? (
        <Alert tone="error">{errorMessage(t, subscription.error)}</Alert>
      ) : null}
      {error ? <Alert tone="error">{error}</Alert> : null}
      {notice ? (
        <p role="status" className="text-sm font-medium">
          {notice}
        </p>
      ) : null}
      {view && current ? (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Card aria-labelledby="subscription-current-title">
            <div className="flex flex-col gap-2">
              <h2 id="subscription-current-title" className="text-lg font-semibold">
                {t('subscription.currentTitle')}
              </h2>
              <p className="font-semibold">
                {t('subscription.current', {
                  plan: t(`subscription.plans.${current.name}`),
                  price: formatEuros(current.priceEur),
                })}
              </p>
              <p className="text-sm text-muted">
                {view.since
                  ? t('subscription.since', { date: formatDate(view.since) })
                  : t('subscription.byDefault')}
              </p>
              {view.simulatedPayment ? null : (
                <Alert tone="error">{t('subscription.closed')}</Alert>
              )}
            </div>
          </Card>

          <Card aria-labelledby="subscription-quotas-title">
            <div className="flex flex-col gap-3">
              <h2 id="subscription-quotas-title" className="text-lg font-semibold">
                {t('subscription.quotasTitle')}
              </h2>
              {usage.isError ? <Alert tone="error">{errorMessage(t, usage.error)}</Alert> : null}
              {usage.data ? (
                <>
                  <p className="text-sm text-muted">
                    {t('subscription.quotasIntro', { date: formatDate(usage.data.nextReset) })}
                  </p>
                  <QuotaList usage={usage.data} />
                  <SpendList ai={usage.data.ai} />
                </>
              ) : null}
            </div>
          </Card>

          <section aria-labelledby="subscription-plans-title" className="flex flex-col gap-3">
            <h2 id="subscription-plans-title" className="text-lg font-semibold">
              {t('subscription.plansTitle')}
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              {view.plans.map((plan) => (
                <PlanCard
                  key={plan.name}
                  plan={plan}
                  current={plan.name === view.plan}
                  open={view.simulatedPayment && !busy}
                  onChoose={() => setChoice(plan.name)}
                />
              ))}
            </div>
          </section>

          <CostsCard />

          <Card aria-labelledby="subscription-history-title" className="lg:col-span-2">
            <div className="flex flex-col gap-2">
              <h2 id="subscription-history-title" className="text-lg font-semibold">
                {t('subscription.historyTitle')}
              </h2>
              {view.history.length === 0 ? (
                <p className="text-sm">{t('subscription.noHistory')}</p>
              ) : (
                <ul className="flex flex-col gap-1 text-sm">
                  {view.history.map((event) => (
                    <li key={event.at}>
                      {t('subscription.historyItem', {
                        date: formatDateTime(event.at),
                        from: event.from ? t(`subscription.plans.${event.from}`) : '—',
                        to: t(`subscription.plans.${event.to}`),
                        price: formatEuros(event.priceEur),
                      })}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
        </div>
      ) : null}
      <Dialog
        open={choice !== null}
        onClose={() => setChoice(null)}
        title={t('subscription.confirmTitle', {
          plan: choice ? t(`subscription.plans.${choice}`) : '',
        })}
      >
        <p className="text-sm">{t('subscription.confirmBody')}</p>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => setChoice(null)}>
            {t('subscription.cancel')}
          </Button>
          <Button loading={busy} onClick={() => (choice ? void change(choice) : undefined)}>
            {t('subscription.switch', {
              plan: choice ? t(`subscription.plans.${choice}`) : '',
            })}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}

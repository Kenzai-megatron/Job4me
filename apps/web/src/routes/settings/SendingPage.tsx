import type { SendRulesValues, SendRulesView } from '@job4me/contracts';
import { formatDateTime } from '@job4me/i18n';
import {
  Alert,
  Button,
  Card,
  CheckboxField,
  CheckboxGroup,
  TextAreaField,
  TextField,
} from '@job4me/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../api/client';
import { sendRulesQuery } from '../../api/sending';
import { errorMessage } from '../../components/errors';
import { useWithReauth } from '../../components/ReauthProvider';
import { SettingsTabs } from './SettingsTabs';

const DAYS = ['1', '2', '3', '4', '5', '6', '7'];

/**
 * The stop button and the state of the queue: stopped, suspended, or sending. On the home page
 * too: one gesture stops everything (specification, section 7).
 */
export function StopCard({ view }: { view: SendRulesView }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const withReauth = useWithReauth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const halted = view.stoppedAt ?? view.suspendedAt;

  const run = async (action: 'stop' | 'resume') => {
    setBusy(true);
    setError(null);
    try {
      const call = () => api.post<SendRulesView>(`/api/sending/${action}`, {});
      const updated = action === 'stop' ? await call() : await withReauth(call);
      queryClient.setQueryData(sendRulesQuery.queryKey, updated);
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card aria-labelledby="sending-state-title">
      <div className="flex flex-col gap-3">
        <h2 id="sending-state-title" className="text-lg font-semibold">
          {t('sending.stateTitle')}
        </h2>
        {view.stoppedAt ? (
          <Alert tone="error">
            {t('sending.stoppedSince', { date: formatDateTime(view.stoppedAt) })}
          </Alert>
        ) : null}
        {view.suspendedAt ? (
          <Alert tone="error">
            {t('sending.suspendedSince', { date: formatDateTime(view.suspendedAt) })}
          </Alert>
        ) : null}
        {halted ? null : <p className="text-sm">{t('sending.running')}</p>}
        <p className="text-sm text-muted">
          {t('sending.quota', { count: view.sentLast7Days, quota: view.weeklyQuota })}
        </p>
        {error ? <Alert tone="error">{error}</Alert> : null}
        {halted ? (
          <Button className="self-start" loading={busy} onClick={() => void run('resume')}>
            {t('sending.resume')}
          </Button>
        ) : (
          <Button
            className="self-start"
            variant="danger"
            loading={busy}
            onClick={() => void run('stop')}
          >
            {t('sending.stop')}
          </Button>
        )}
      </div>
    </Card>
  );
}

function RulesForm({ view }: { view: SendRulesView }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const withReauth = useWithReauth();
  const [rules, setRules] = useState<SendRulesValues>(view.rules);
  const [keywords, setKeywords] = useState(view.rules.excludedKeywords.join('\n'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setRules(view.rules);
    setKeywords(view.rules.excludedKeywords.join('\n'));
  }, [view.rules]);

  const set = <K extends keyof SendRulesValues>(key: K, value: SendRulesValues[K]) => {
    setSaved(false);
    setRules((current) => ({ ...current, [key]: value }));
  };
  const number = (value: string) => (value === '' ? Number.NaN : Number(value));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    const body: SendRulesValues = {
      ...rules,
      excludedKeywords: keywords
        .split(/[\n,;]/)
        .map((word) => word.trim())
        .filter(Boolean),
    };
    try {
      const updated = await withReauth(() => api.put<SendRulesView>('/api/send-rules', body));
      queryClient.setQueryData(sendRulesQuery.queryKey, updated);
      setSaved(true);
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(false);
    }
  };

  const { bounds } = view;
  return (
    <Card aria-labelledby="sending-rules-title">
      <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
        <h2 id="sending-rules-title" className="text-lg font-semibold">
          {t('sending.rulesTitle')}
        </h2>
        <p className="text-sm text-muted">{t('sending.rulesIntro')}</p>
        <div className="flex flex-col gap-1">
          <CheckboxField
            label={t('sending.testMode')}
            checked={rules.testMode}
            onChange={(event) => set('testMode', event.target.checked)}
          />
          <p className="text-sm text-muted">{t('sending.testModeHint')}</p>
        </div>
        <div className="flex flex-col gap-1">
          <CheckboxField
            label={t('sending.automatic')}
            checked={rules.automatic}
            onChange={(event) => set('automatic', event.target.checked)}
          />
          <p className="text-sm text-muted">{t('sending.automaticHint')}</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t('sending.minScore')}
            hint={t('sending.between', bounds.minScore)}
            type="number"
            inputMode="numeric"
            min={bounds.minScore.min}
            max={bounds.minScore.max}
            value={Number.isNaN(rules.minScore) ? '' : rules.minScore}
            onChange={(event) => set('minScore', number(event.target.value))}
          />
          <TextField
            label={t('sending.cancelDelay')}
            hint={t('sending.between', bounds.cancelDelayMinutes)}
            type="number"
            inputMode="numeric"
            min={bounds.cancelDelayMinutes.min}
            max={bounds.cancelDelayMinutes.max}
            value={Number.isNaN(rules.cancelDelayMinutes) ? '' : rules.cancelDelayMinutes}
            onChange={(event) => set('cancelDelayMinutes', number(event.target.value))}
          />
          <TextField
            label={t('sending.companyInterval')}
            hint={t('sending.between', bounds.companyIntervalDays)}
            type="number"
            inputMode="numeric"
            min={bounds.companyIntervalDays.min}
            max={bounds.companyIntervalDays.max}
            value={Number.isNaN(rules.companyIntervalDays) ? '' : rules.companyIntervalDays}
            onChange={(event) => set('companyIntervalDays', number(event.target.value))}
          />
        </div>
        <CheckboxGroup
          legend={t('sending.days')}
          options={DAYS.map((day) => ({ value: day, label: t(`sources.weekdays.${day}`) }))}
          value={rules.windowDays.map(String)}
          onChange={(days) =>
            set(
              'windowDays',
              days.map(Number).sort((a, b) => a - b),
            )
          }
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <TextField
            label={t('sending.from')}
            type="number"
            inputMode="numeric"
            min={0}
            max={23}
            value={Number.isNaN(rules.windowStartHour) ? '' : rules.windowStartHour}
            onChange={(event) => set('windowStartHour', number(event.target.value))}
          />
          <TextField
            label={t('sending.to')}
            type="number"
            inputMode="numeric"
            min={1}
            max={24}
            value={Number.isNaN(rules.windowEndHour) ? '' : rules.windowEndHour}
            onChange={(event) => set('windowEndHour', number(event.target.value))}
          />
        </div>
        <TextAreaField
          label={t('sending.keywords')}
          hint={t('sending.keywordsHint')}
          rows={3}
          value={keywords}
          onChange={(event) => {
            setSaved(false);
            setKeywords(event.target.value);
          }}
        />
        <CheckboxField
          label={t('sending.attachDocx')}
          checked={rules.attachDocx}
          onChange={(event) => set('attachDocx', event.target.checked)}
        />
        {error ? <Alert tone="error">{error}</Alert> : null}
        {saved ? (
          <p role="status" className="text-sm font-medium">
            {t('sending.saved')}
          </p>
        ) : null}
        <Button type="submit" className="self-start" loading={busy}>
          {t('sending.save')}
        </Button>
      </form>
    </Card>
  );
}

/**
 * Settings > Envois (phase 5 plan, section 9; ADR 0024): the stop button, the quota, and Mehdi's
 * rules, changed after a fresh identity check. Nothing is sent from here.
 */
export function SendingPage() {
  const { t } = useTranslation();
  const query = useQuery(sendRulesQuery);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{t('sending.title')}</h1>
        <p className="text-muted">{t('sending.intro')}</p>
      </div>
      <SettingsTabs />
      {query.isError ? <Alert tone="error">{errorMessage(t, query.error)}</Alert> : null}
      {query.data ? (
        <>
          <StopCard view={query.data} />
          <RulesForm view={query.data} />
        </>
      ) : null}
    </div>
  );
}

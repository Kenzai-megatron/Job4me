import type { CoachAction, CoachMessage, CoachView, Dossier } from '@job4me/contracts';
import { formatDateTime } from '@job4me/i18n';
import { Alert, Button, Card, Dialog, TextAreaField } from '@job4me/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { clsx } from 'clsx';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../api/client';
import { coachQuery } from '../../api/coach';
import { errorMessage } from '../../components/errors';

/** An action the coach proposes: Mehdi alone starts it, through the API and its rules. */
function ActionButton({ action }: { action: CoachAction }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const label = t(`coach.actions.${action.kind}`, { title: action.title });

  if (action.kind === 'interview_prep' && action.applicationId) {
    return (
      <Link
        to="/applications/$applicationId"
        params={{ applicationId: action.applicationId }}
        className="inline-flex min-h-11 items-center self-start rounded-md border border-line-strong px-4 text-sm font-semibold text-accent hover:bg-accent-soft"
      >
        {label}
      </Link>
    );
  }

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      if (action.kind === 'prepare_dossier' && action.offerId) {
        const dossier = await api.post<Dossier>(`/api/offers/${action.offerId}/dossier`, {});
        await queryClient.invalidateQueries({ queryKey: ['documents'] });
        await navigate({ to: '/documents/dossiers/$dossierId', params: { dossierId: dossier.id } });
        return;
      }
      if (action.kind === 'schedule_follow_up' && action.applicationId) {
        await api.post(`/api/applications/${action.applicationId}/follow-up`, {
          action: 'schedule',
        });
        await queryClient.invalidateQueries({ queryKey: ['applications'] });
        setDone(t('coach.followUpScheduled'));
      }
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-1">
      <Button
        className="self-start"
        variant="secondary"
        loading={busy}
        disabled={done !== null}
        onClick={() => void run()}
      >
        {label}
      </Button>
      {error ? <Alert tone="error">{error}</Alert> : null}
      {done ? (
        <p role="status" className="text-sm font-medium">
          {done}
        </p>
      ) : null}
    </div>
  );
}

function Message({ message }: { message: CoachMessage }) {
  const { t } = useTranslation();
  const mine = message.author === 'user';
  return (
    <li className={clsx('flex flex-col gap-2', mine ? 'items-end' : 'items-start')}>
      <span className="text-xs text-muted">
        {[mine ? t('coach.you') : t('coach.coach'), formatDateTime(message.createdAt)].join(' · ')}
      </span>
      {message.status === 'queued' || message.status === 'running' ? (
        <p role="status" className="text-sm text-muted">
          {t('coach.thinking')}
        </p>
      ) : message.status === 'failed' ? (
        <Alert tone="error">
          {t(`coach.errors.${message.errorCode ?? 'ai_failed'}`, {
            defaultValue: t('coach.errors.ai_failed'),
          })}
        </Alert>
      ) : (
        <div
          className={clsx(
            'max-w-[42rem] rounded-lg px-4 py-3 text-sm whitespace-pre-wrap',
            mine ? 'bg-accent-soft' : 'border border-line bg-surface',
          )}
        >
          {message.text}
        </div>
      )}
      {message.actions.length > 0 ? (
        <div className="flex flex-col gap-2">
          {message.actions.map((action) => (
            <ActionButton
              key={`${action.kind}-${action.offerId ?? action.applicationId}`}
              action={action}
            />
          ))}
        </div>
      ) : null}
    </li>
  );
}

/** The strategy note of the week: only the points whose numbers are the code's (ADR 0027). */
function StrategyCard({ note }: { note: CoachView['strategy'] }) {
  const { t } = useTranslation();
  const content = note?.content?.type === 'strategy_note' ? note.content : null;
  const dropped = content
    ? [...content.findings, ...content.adjustments].filter((point) => !point.kept).length
    : 0;
  return (
    <Card aria-labelledby="coach-strategy-title">
      <div className="flex flex-col gap-3">
        <h2 id="coach-strategy-title" className="text-lg font-semibold">
          {t('coach.strategy.title')}
        </h2>
        <p className="text-sm text-muted">{t('coach.strategy.intro')}</p>
        {note && content ? (
          <>
            <p className="text-sm text-muted">
              {t('coach.strategy.date', { date: formatDateTime(note.createdAt) })}
            </p>
            {(['findings', 'adjustments'] as const).map((part) =>
              content[part].some((point) => point.kept) ? (
                <div key={part} className="flex flex-col gap-1 text-sm">
                  <p className="font-semibold">{t(`coach.strategy.${part}`)}</p>
                  <ul className="list-disc pl-5">
                    {content[part]
                      .filter((point) => point.kept)
                      .map((point) => (
                        <li key={point.text}>{point.text}</li>
                      ))}
                  </ul>
                </div>
              ) : null,
            )}
            {dropped > 0 ? (
              <p className="text-sm text-muted">
                {t('coach.strategy.dropped', { count: dropped })}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-sm">{t('coach.strategy.empty')}</p>
        )}
      </div>
    </Card>
  );
}

/**
 * The Premium coach (phase 6 plan, section 7; ADR 0027): a conversation with Claude, which reads
 * what Job4me prepares, and proposes actions that Mehdi alone starts. Nothing leaves without the
 * sending rules.
 */
export function CoachPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const coach = useQuery(coachQuery);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const data = coach.data;

  const send = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const updated = await api.post<CoachView>('/api/coach/messages', { text });
      queryClient.setQueryData(coachQuery.queryKey, updated);
      setText('');
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(false);
    }
  };

  const clear = async () => {
    setConfirming(false);
    setError(null);
    try {
      const updated = await api.delete<CoachView>('/api/coach/messages');
      queryClient.setQueryData(coachQuery.queryKey, updated);
    } catch (caught) {
      setError(errorMessage(t, caught));
    }
  };

  const remaining = data ? Math.max(0, data.limits.messagesPerDay - data.limits.usedToday) : 0;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight md:text-3xl">{t('coach.title')}</h1>
        <p className="text-muted">{t('coach.intro')}</p>
      </div>
      {coach.isError ? <Alert tone="error">{errorMessage(t, coach.error)}</Alert> : null}
      {data && !data.allowed ? (
        <Card aria-labelledby="coach-premium-title">
          <div className="flex flex-col gap-3">
            <h2 id="coach-premium-title" className="text-lg font-semibold">
              {t('coach.premiumTitle')}
            </h2>
            <p className="text-sm">{t('coach.premium')}</p>
            <Link
              to="/settings/subscription"
              className="self-start font-semibold text-accent underline underline-offset-4"
            >
              {t('coach.toSubscription')}
            </Link>
          </div>
        </Card>
      ) : null}
      {data?.allowed ? (
        <>
          <StrategyCard note={data.strategy} />
          <Card aria-labelledby="coach-conversation-title">
            <div className="flex flex-col gap-4">
              <h2 id="coach-conversation-title" className="text-lg font-semibold">
                {t('coach.conversation')}
              </h2>
              <p className="text-sm text-muted">{t('coach.hint')}</p>
              {data.messages.length === 0 ? (
                <p className="text-sm">{t('coach.empty')}</p>
              ) : (
                <ul className="flex flex-col gap-4">
                  {data.messages.map((message) => (
                    <Message key={message.id} message={message} />
                  ))}
                </ul>
              )}
              {error ? <Alert tone="error">{error}</Alert> : null}
              <form onSubmit={(event) => void send(event)} className="flex flex-col gap-3">
                <TextAreaField
                  label={t('coach.message')}
                  hint={t('coach.remaining', { count: remaining })}
                  value={text}
                  maxLength={data.limits.messageChars}
                  rows={4}
                  onChange={(event) => setText(event.target.value)}
                />
                <div className="flex flex-wrap gap-3">
                  <Button
                    type="submit"
                    loading={busy}
                    disabled={data.pending || text.trim() === '' || remaining === 0}
                  >
                    {t('coach.send')}
                  </Button>
                  {data.messages.length > 0 ? (
                    <Button type="button" variant="secondary" onClick={() => setConfirming(true)}>
                      {t('coach.clear')}
                    </Button>
                  ) : null}
                </div>
              </form>
            </div>
          </Card>
          <Dialog
            open={confirming}
            onClose={() => setConfirming(false)}
            title={t('coach.clearTitle')}
          >
            <p className="text-sm">{t('coach.clearBody')}</p>
            <div className="flex flex-wrap justify-end gap-3">
              <Button variant="secondary" onClick={() => setConfirming(false)}>
                {t('coach.cancel')}
              </Button>
              <Button variant="danger" onClick={() => void clear()}>
                {t('coach.clearConfirm')}
              </Button>
            </div>
          </Dialog>
        </>
      ) : null}
    </div>
  );
}

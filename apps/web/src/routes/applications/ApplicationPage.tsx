import type { Application, ApplicationStatus } from '@job4me/contracts';
import { formatDateTime } from '@job4me/i18n';
import { Alert, Button, Card, Spinner, TextField } from '@job4me/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { applicationQuery } from '../../api/applications';
import { api, ApiError } from '../../api/client';
import { safeLink } from '../../api/collect';
import { sessionQuery } from '../../api/queries';
import { errorMessage } from '../../components/errors';
import { CoachSection } from './CoachSection';

/** A rule, a gate or a reason of the queue, as one sentence. */
function findingText(t: TFunction, finding: { name: string; detail?: string | undefined }): string {
  const detail = finding.detail ?? '';
  switch (finding.name) {
    case 'pieces':
      return t(`sending.pieces.${detail || 'not_ready'}`);
    case 'company_contacted':
      return t('sending.gates.company_contacted', { date: detail ? formatDateTime(detail) : '' });
    case 'recipient_doubt':
      return t('sending.gates.recipient_doubt', {
        reason: t(`sending.recipientReasons.${detail || 'other_domain'}`),
      });
    case 'score':
      return detail ? t('sending.gates.score', { detail }) : t('sending.gates.noScore');
    case 'confidence':
      return t('sending.gates.confidence');
    case 'window':
    case 'send_failed':
    case 'test_mode_off':
      return t(`sending.held.${finding.name}`, { detail });
    default:
      return t(`sending.guards.${finding.name}`, { detail });
  }
}

/**
 * By mail: the recipient found in the offer, what holds the mail, what Mehdi decides, then the
 * approval, the cancellation until it leaves, and where it went (ADR 0024).
 */
function SendingSection({
  application,
  onChange,
}: {
  application: Application;
  onChange: (updated: Application) => void;
}) {
  const { t } = useTranslation();
  // A test profile (ADR 0031) sends nothing for real: its sends are simulated.
  const simulated = Boolean(useQuery(sessionQuery).data?.acting);
  const [busy, setBusy] = useState<'channel' | 'approve' | 'cancel' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sending = application.sending;
  const switchable = ['to_review', 'ready', 'awaiting_approval'].includes(application.status);

  const call = async (action: 'channel' | 'approve' | 'cancel', path: string, body: object) => {
    setBusy(action);
    setError(null);
    try {
      onChange(await api.post<Application>(path, body));
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(null);
    }
  };
  const base = `/api/applications/${application.id}`;

  if (!sending) {
    return switchable && application.recipient ? (
      <Card aria-labelledby="application-sending-title">
        <div className="flex flex-col gap-3">
          <h2 id="application-sending-title" className="text-lg font-semibold">
            {t('sending.application.title')}
          </h2>
          <p className="text-sm">
            {t('sending.application.mailPossible', { address: application.recipient })}
          </p>
          {error ? <Alert tone="error">{error}</Alert> : null}
          <Button
            className="self-start"
            variant="secondary"
            loading={busy === 'channel'}
            onClick={() => void call('channel', `${base}/channel`, { channel: 'mail' })}
          >
            {t('sending.application.byMail')}
          </Button>
        </div>
      </Card>
    ) : null;
  }

  const { recipient } = sending;
  const others = recipient.candidates.filter((address) => address !== recipient.address);
  const waiting = application.status === 'awaiting_approval';
  return (
    <Card aria-labelledby="application-sending-title">
      <div className="flex flex-col gap-3">
        <h2 id="application-sending-title" className="text-lg font-semibold">
          {t('sending.application.title')}
        </h2>
        {recipient.address ? (
          <p className="text-sm">
            {t('sending.application.recipient', {
              address: recipient.address,
              reason: t(`sending.recipientReasons.${recipient.reason}`),
            })}
          </p>
        ) : null}
        {others.length > 0 ? (
          <p className="text-sm text-muted">
            {t('sending.application.others', { addresses: others.join(', ') })}
          </p>
        ) : null}
        {application.status === 'scheduled' && application.scheduledAt ? (
          <p className="text-sm font-medium">
            {t('sending.application.scheduled', {
              date: formatDateTime(application.scheduledAt),
            })}
          </p>
        ) : null}
        {application.status === 'sending' ? (
          <p className="text-sm font-medium">{t('sending.application.sendingNow')}</p>
        ) : null}
        {application.sentAt && application.sentTo ? (
          <p className="text-sm font-medium">
            {t(
              application.sentInTestMode
                ? 'sending.application.sentTest'
                : 'sending.application.sent',
              {
                date: formatDateTime(application.sentAt),
                to: application.sentTo,
              },
            )}
          </p>
        ) : null}
        {application.sentAt && simulated ? (
          <Alert tone="info">{t('sending.application.simulated')}</Alert>
        ) : null}
        {application.status === 'to_verify' ? (
          <Alert tone="error">{t('sending.application.toVerify')}</Alert>
        ) : null}
        {application.replyDetectedAt &&
        (application.status === 'sent' || application.status === 'followed_up') ? (
          <Alert tone="info">
            {t('sending.application.replyDetected', {
              date: formatDateTime(application.replyDetectedAt),
            })}
          </Alert>
        ) : null}
        {waiting && application.heldAt && application.heldReasons.length > 0 ? (
          <Alert tone="info">
            <p>{t('sending.application.held', { date: formatDateTime(application.heldAt) })}</p>
            <ul className="mt-1 list-disc pl-5">
              {application.heldReasons.map((reason, index) => (
                <li key={`${reason.name}-${index}`}>{findingText(t, reason)}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
        {sending.testMode && (waiting || application.status === 'scheduled') ? (
          <p className="text-sm font-medium">{t('sending.application.testMode')}</p>
        ) : null}
        {waiting && sending.guards.length > 0 ? (
          <Alert tone="error">
            <p>{t('sending.application.guardsTitle')}</p>
            <ul className="mt-1 list-disc pl-5">
              {sending.guards.map((guard, index) => (
                <li key={`${guard.name}-${index}`}>{findingText(t, guard)}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
        {waiting && sending.gates.length > 0 ? (
          <div className="text-sm">
            <p className="font-medium">{t('sending.application.gatesTitle')}</p>
            <ul className="mt-1 list-disc pl-5">
              {sending.gates.map((gate) => (
                <li key={gate.name}>{findingText(t, gate)}</li>
              ))}
            </ul>
          </div>
        ) : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        <div className="flex flex-wrap gap-3">
          {waiting && sending.guards.length === 0 ? (
            <Button
              loading={busy === 'approve'}
              disabled={busy !== null}
              onClick={() => void call('approve', `${base}/approve`, {})}
            >
              {t('sending.application.approve')}
            </Button>
          ) : null}
          {application.status === 'scheduled' ? (
            <Button
              variant="danger"
              loading={busy === 'cancel'}
              disabled={busy !== null}
              onClick={() => void call('cancel', `${base}/cancel`, {})}
            >
              {t('sending.application.cancel')}
            </Button>
          ) : null}
          {switchable ? (
            <Button
              variant="secondary"
              loading={busy === 'channel'}
              disabled={busy !== null}
              onClick={() => void call('channel', `${base}/channel`, { channel: 'site' })}
            >
              {t('sending.application.bySite')}
            </Button>
          ) : null}
        </div>
        {waiting && sending.guards.length === 0 ? (
          <p className="text-sm text-muted">{t('sending.application.approveHint')}</p>
        ) : null}
      </div>
    </Card>
  );
}

/**
 * The follow-up (ADR 0025): proposed once after 7 working days without an answer, the text it
 * would send shown first; by the site, a reminder only.
 */
function FollowUpSection({
  application,
  onChange,
}: {
  application: Application;
  onChange: (updated: Application) => void;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<'schedule' | 'cancel' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const followUp = application.followUp;
  if (!followUp || followUp.status === 'declined') return null;
  const byMail = application.channel === 'mail';

  const act = async (action: 'schedule' | 'cancel' | 'decline') => {
    setBusy(action);
    setError(null);
    try {
      onChange(
        await api.post<Application>(`/api/applications/${application.id}/follow-up`, { action }),
      );
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(null);
    }
  };
  const since = application.sentAt ? formatDateTime(application.sentAt) : '';

  return (
    <Card aria-labelledby="application-follow-up-title">
      <div className="flex flex-col gap-3">
        <h2 id="application-follow-up-title" className="text-lg font-semibold">
          {t('followUp.title')}
        </h2>
        {followUp.status === 'proposed' ? (
          <p className="text-sm">
            {byMail
              ? t('followUp.proposed', { date: since })
              : t('followUp.reminder', { date: since })}
          </p>
        ) : null}
        {followUp.status === 'proposed' &&
        application.heldAt &&
        application.heldReasons.length > 0 ? (
          <Alert tone="info">
            <p>{t('followUp.held', { date: formatDateTime(application.heldAt) })}</p>
            <ul className="mt-1 list-disc pl-5">
              {application.heldReasons.map((reason, index) => (
                <li key={`${reason.name}-${index}`}>{findingText(t, reason)}</li>
              ))}
            </ul>
          </Alert>
        ) : null}
        {followUp.status === 'scheduled' && followUp.scheduledAt ? (
          <p className="text-sm font-medium">
            {t('followUp.scheduled', { date: formatDateTime(followUp.scheduledAt) })}
          </p>
        ) : null}
        {followUp.status === 'sending' ? (
          <p className="text-sm font-medium">{t('followUp.sending')}</p>
        ) : null}
        {followUp.status === 'sent' && followUp.sentAt ? (
          <p className="text-sm font-medium">
            {t('followUp.sent', { date: formatDateTime(followUp.sentAt), to: followUp.to ?? '' })}
          </p>
        ) : null}
        {followUp.status === 'to_verify' ? (
          <Alert tone="error">{t('followUp.toVerify')}</Alert>
        ) : null}
        {followUp.preview ? (
          <div className="flex flex-col gap-1 rounded-md border border-line p-3 text-sm">
            <p className="font-semibold">{followUp.preview.subject}</p>
            <p className="whitespace-pre-line">{followUp.preview.text}</p>
          </div>
        ) : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        <div className="flex flex-wrap gap-3">
          {byMail && followUp.status === 'proposed' ? (
            <Button
              loading={busy === 'schedule'}
              disabled={busy !== null}
              onClick={() => void act('schedule')}
            >
              {t('followUp.schedule')}
            </Button>
          ) : null}
          {followUp.status === 'scheduled' ? (
            <Button
              variant="danger"
              loading={busy === 'cancel'}
              disabled={busy !== null}
              onClick={() => void act('cancel')}
            >
              {t('followUp.cancel')}
            </Button>
          ) : null}
          {followUp.status === 'proposed' ? (
            <Button
              variant="secondary"
              loading={busy === 'decline'}
              disabled={busy !== null}
              onClick={() => void act('decline')}
            >
              {byMail ? t('followUp.decline') : t('followUp.dismiss')}
            </Button>
          ) : null}
        </div>
      </div>
    </Card>
  );
}

/**
 * An application (phase 5 plan, section 6): where it stands, the link to apply by the site, the
 * changes Mehdi may make by hand, and its history. No mail leaves from here.
 */
export function ApplicationPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { applicationId } = useParams({ strict: false });
  const id = applicationId ?? '';
  const query = useQuery({ ...applicationQuery(id), enabled: id !== '' });
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<ApplicationStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const application = query.data;

  const move = async (status: ApplicationStatus) => {
    setBusy(status);
    setError(null);
    try {
      const updated = await api.post<Application>(`/api/applications/${id}/status`, {
        status,
        note: note.trim() || null,
      });
      queryClient.setQueryData(applicationQuery(id).queryKey, updated);
      await queryClient.invalidateQueries({ queryKey: ['applications', 'list'] });
      setNote('');
    } catch (caught) {
      setError(errorMessage(t, caught));
      // Moved meanwhile (another tab, the send service): the page shows where it stands now.
      if (caught instanceof ApiError && caught.code === 'status_not_allowed') {
        await queryClient.invalidateQueries({ queryKey: applicationQuery(id).queryKey });
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/applications"
        className="text-sm font-medium text-accent underline underline-offset-4"
      >
        {t('applications.back')}
      </Link>
      {query.isPending && id !== '' ? (
        <p role="status" className="flex items-center gap-2 text-muted">
          <Spinner />
          {t('common.loading')}
        </p>
      ) : null}
      {query.isError ? <Alert tone="error">{errorMessage(t, query.error)}</Alert> : null}
      {application ? (
        <>
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
              {application.offerTitle}
            </h1>
            <p className="text-muted">
              {[
                application.offerCompany,
                t(`applications.statuses.${application.status}`),
                t(`applications.channels.${application.channel}`),
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <div className="flex flex-wrap gap-4 text-sm">
              {safeLink(application.applyUrl) ? (
                <a
                  href={safeLink(application.applyUrl) ?? undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-accent underline underline-offset-4"
                >
                  {t('applications.applyLink')}
                </a>
              ) : null}
              {application.dossierId ? (
                <Link
                  to="/documents/dossiers/$dossierId"
                  params={{ dossierId: application.dossierId }}
                  className="font-semibold text-accent underline underline-offset-4"
                >
                  {t('applications.toDossier')}
                </Link>
              ) : null}
            </div>
          </div>

          {/* Two columns on a computer: the steps on the left, actions and history on the right. */}
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="flex min-w-0 flex-col gap-6">
              <SendingSection
                application={application}
                onChange={(updated) => {
                  queryClient.setQueryData(applicationQuery(id).queryKey, updated);
                  void queryClient.invalidateQueries({ queryKey: ['applications', 'list'] });
                }}
              />

              <FollowUpSection
                application={application}
                onChange={(updated) => {
                  queryClient.setQueryData(applicationQuery(id).queryKey, updated);
                  void queryClient.invalidateQueries({ queryKey: ['applications', 'list'] });
                }}
              />

              <CoachSection application={application} />
            </div>
            <div className="flex min-w-0 flex-col gap-6">
              <Card aria-labelledby="application-actions-title">
                <div className="flex flex-col gap-3">
                  <h2 id="application-actions-title" className="text-lg font-semibold">
                    {t('applications.actionsTitle')}
                  </h2>
                  {application.status === 'to_review' && application.dossierStatus === 'draft' ? (
                    <p className="text-sm text-muted">{t('applications.draftHint')}</p>
                  ) : null}
                  {application.status === 'ready' && application.dossierStatus === 'draft' ? (
                    <Alert tone="info">{t('applications.backToDraft')}</Alert>
                  ) : null}
                  {application.channel === 'site' && application.status === 'ready' ? (
                    <p className="text-sm text-muted">{t('applications.siteHint')}</p>
                  ) : null}
                  {error ? <Alert tone="error">{error}</Alert> : null}
                  {application.next.length === 0 ? (
                    <p className="text-sm text-muted">{t('applications.noAction')}</p>
                  ) : (
                    <>
                      <TextField
                        label={t('applications.note')}
                        hint={t('applications.noteHint')}
                        value={note}
                        maxLength={500}
                        onChange={(event) => setNote(event.target.value)}
                      />
                      <div className="flex flex-wrap gap-3">
                        {application.next.map((status) => (
                          <Button
                            key={status}
                            variant={status === 'archived' ? 'secondary' : 'primary'}
                            loading={busy === status}
                            disabled={busy !== null}
                            onClick={() => void move(status)}
                          >
                            {t(`applications.moves.${status}`)}
                          </Button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </Card>

              <Card aria-labelledby="application-history-title">
                <div className="flex flex-col gap-3">
                  <h2 id="application-history-title" className="text-lg font-semibold">
                    {t('applications.historyTitle')}
                  </h2>
                  <ol className="flex flex-col divide-y divide-line">
                    {[...application.events].reverse().map((event, index) => (
                      <li key={`${event.at}-${index}`} className="flex flex-col gap-1 py-2 text-sm">
                        <span>
                          {t('applications.eventLine', {
                            date: formatDateTime(event.at),
                            status: t(`applications.statuses.${event.toStatus}`),
                            actor: t(`applications.actors.${event.actor}`),
                          })}
                        </span>
                        {event.note ? <span className="text-muted">{event.note}</span> : null}
                      </li>
                    ))}
                  </ol>
                </div>
              </Card>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

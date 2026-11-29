import type { Application, ApplicationStatus } from '@job4me/contracts';
import { formatDateTime } from '@job4me/i18n';
import { Alert, Button, Card, Spinner, TextField } from '@job4me/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { applicationQuery } from '../../api/applications';
import { api, ApiError } from '../../api/client';
import { safeLink } from '../../api/collect';
import { errorMessage } from '../../components/errors';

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
        </>
      ) : null}
    </div>
  );
}

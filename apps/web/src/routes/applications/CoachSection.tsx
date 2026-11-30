import type {
  Application,
  ApplicationCoach,
  CoachDocument,
  CoachLine,
  DocumentLine,
} from '@job4me/contracts';
import { Alert, Button, Card } from '@job4me/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../api/client';
import { applicationCoachQuery } from '../../api/coach';
import { errorMessage } from '../../components/errors';
import { LineText } from '../documents/preview';

/** A line of the coach read like a line of a dossier: a blocked one says why (ADR 0021). */
function Line({ line }: { line: CoachLine }) {
  const shown: DocumentLine = {
    key: 'coach',
    text: line.text,
    sources: [],
    origin: 'claude',
    check: line.check,
  };
  return <LineText line={shown} />;
}

function Pending({ document }: { document: CoachDocument | null }) {
  const { t } = useTranslation();
  if (!document) return null;
  if (document.status === 'queued' || document.status === 'running') {
    return (
      <p role="status" className="text-sm text-muted">
        {t('coach.documents.writing')}
      </p>
    );
  }
  if (document.status === 'failed') {
    return (
      <Alert tone="error">
        {t(`coach.errors.${document.errorCode ?? 'ai_failed'}`, {
          defaultValue: t('coach.errors.ai_failed'),
        })}
      </Alert>
    );
  }
  return null;
}

/**
 * The coach on an application (Premium; ADR 0027): the interview preparation, and the follow-up
 * draft of a mail that left. Every line cites its facts and passed the check, or says why not; a
 * draft with a blocked line cannot be adopted.
 */
export function CoachSection({ application }: { application: Application }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const coach = useQuery(applicationCoachQuery(application.id));
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const data = coach.data;
  const sentByMail = application.channel === 'mail' && application.sentAt !== null;

  const call = async (name: string, request: () => Promise<ApplicationCoach>) => {
    setBusy(name);
    setError(null);
    try {
      queryClient.setQueryData(applicationCoachQuery(application.id).queryKey, await request());
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(null);
    }
  };

  const interview = data?.interview;
  const prep = interview?.content?.type === 'interview_prep' ? interview.content : null;
  const followUp = data?.followUp;
  const draft = followUp?.content?.type === 'follow_up_draft' ? followUp.content : null;
  const draftBlocked = draft ? draft.lines.some((line) => line.check.status !== 'ok') : true;
  const pending = (document: CoachDocument | null | undefined) =>
    document?.status === 'queued' || document?.status === 'running';

  return (
    <Card aria-labelledby="application-coach-title">
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <h2 id="application-coach-title" className="text-lg font-semibold">
            {t('coach.documents.title')}
          </h2>
          <p className="text-sm text-muted">{t('coach.documents.intro')}</p>
        </div>
        {coach.isError ? <Alert tone="error">{errorMessage(t, coach.error)}</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {data && !data.allowed ? (
          <p className="text-sm">
            {t('coach.premium')}{' '}
            <Link
              to="/settings/subscription"
              className="font-semibold text-accent underline underline-offset-4"
            >
              {t('coach.toSubscription')}
            </Link>
          </p>
        ) : null}
        {data?.allowed ? (
          <>
            <section aria-labelledby="coach-interview-title" className="flex flex-col gap-3">
              <h3 id="coach-interview-title" className="font-semibold">
                {t('coach.documents.interviewTitle')}
              </h3>
              <Pending document={data.interview} />
              {prep ? (
                <>
                  <ol className="flex list-decimal flex-col gap-4 pl-5">
                    {prep.questions.map((question) => (
                      <li key={question.question} className="flex flex-col gap-1 text-sm">
                        <p className="font-semibold">{question.question}</p>
                        <p className="text-muted">
                          {question.excerptFound
                            ? t('coach.documents.excerpt', { excerpt: question.excerpt })
                            : t('coach.documents.excerptMissing', { excerpt: question.excerpt })}
                        </p>
                        {question.answer ? (
                          <dl className="flex flex-col gap-1">
                            {(['situation', 'task', 'action', 'result'] as const).map((part) => (
                              <div key={part}>
                                <dt className="font-medium">{t(`coach.documents.star.${part}`)}</dt>
                                <dd>
                                  <Line line={question.answer![part]} />
                                </dd>
                              </div>
                            ))}
                          </dl>
                        ) : (
                          <p>{t('coach.documents.noAnswer')}</p>
                        )}
                      </li>
                    ))}
                  </ol>
                  {prep.checks.length > 0 ? (
                    <div className="flex flex-col gap-1 text-sm">
                      <p className="font-semibold">{t('coach.documents.checksTitle')}</p>
                      <ul className="list-disc pl-5">
                        {prep.checks.map((point) => (
                          <li key={point.text}>{point.text}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </>
              ) : null}
              <Button
                className="self-start"
                variant="secondary"
                loading={busy === 'interview'}
                disabled={busy !== null || pending(data.interview)}
                onClick={() =>
                  void call('interview', () =>
                    api.post<ApplicationCoach>(
                      `/api/applications/${application.id}/interview-prep`,
                      {},
                    ),
                  )
                }
              >
                {prep ? t('coach.documents.interviewAgain') : t('coach.documents.interview')}
              </Button>
            </section>

            {sentByMail ? (
              <section aria-labelledby="coach-follow-up-title" className="flex flex-col gap-3">
                <h3 id="coach-follow-up-title" className="font-semibold">
                  {t('coach.documents.followUpTitle')}
                </h3>
                <p className="text-sm text-muted">
                  {data.followUpBody
                    ? t('coach.documents.followUpInUse')
                    : t('coach.documents.followUpTemplate')}
                </p>
                <Pending document={data.followUp} />
                {draft ? (
                  <p className="text-sm">
                    {draft.lines.map((line, index) => (
                      <span key={index}>
                        <Line line={line} />{' '}
                      </span>
                    ))}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-3">
                  <Button
                    variant="secondary"
                    loading={busy === 'draft'}
                    disabled={busy !== null || pending(data.followUp)}
                    onClick={() =>
                      void call('draft', () =>
                        api.post<ApplicationCoach>(
                          `/api/applications/${application.id}/follow-up-draft`,
                          {},
                        ),
                      )
                    }
                  >
                    {draft ? t('coach.documents.draftAgain') : t('coach.documents.draft')}
                  </Button>
                  {draft && followUp ? (
                    <Button
                      loading={busy === 'use'}
                      disabled={busy !== null || draftBlocked}
                      onClick={() =>
                        void call('use', () =>
                          api.post<ApplicationCoach>(
                            `/api/applications/${application.id}/follow-up-draft/use`,
                            { documentId: followUp.id },
                          ),
                        )
                      }
                    >
                      {t('coach.documents.use')}
                    </Button>
                  ) : null}
                  {data.followUpBody ? (
                    <Button
                      variant="secondary"
                      loading={busy === 'template'}
                      disabled={busy !== null}
                      onClick={() =>
                        void call('template', () =>
                          api.post<ApplicationCoach>(
                            `/api/applications/${application.id}/follow-up-draft/use`,
                            { documentId: null },
                          ),
                        )
                      }
                    >
                      {t('coach.documents.template')}
                    </Button>
                  ) : null}
                </div>
                {draft && draftBlocked ? (
                  <p className="text-sm">{t('coach.documents.draftBlocked')}</p>
                ) : null}
              </section>
            ) : null}
          </>
        ) : null}
      </div>
    </Card>
  );
}

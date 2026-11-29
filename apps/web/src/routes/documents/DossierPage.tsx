import {
  type Application,
  type DocumentLanguage,
  documentLanguages,
  type Dossier,
} from '@job4me/contracts';
import { formatDateTime } from '@job4me/i18n';
import { Alert, Button, Card, SelectField, Spinner } from '@job4me/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { applicationQuery, applicationsQuery } from '../../api/applications';
import { api } from '../../api/client';
import { dossierQuery } from '../../api/documents';
import { identityQuery } from '../../api/profile';
import { errorMessage } from '../../components/errors';
import { DocumentVersions } from './DocumentVersions';
import { LineEditor } from './LineEditor';
import {
  blockedLines,
  CopyButton,
  CvPreview,
  Downloads,
  LetterPreview,
  MailPreview,
  mailText,
  wordCount,
} from './preview';

const pending = (dossier: Dossier | undefined) =>
  dossier?.writing.status === 'queued' || dossier?.writing.status === 'running';

/**
 * « Marquer prêt » (phase 4 plan, section 6): refused while a line stays blocked or the CV runs
 * over two pages; any change takes the dossier back to draft.
 */
function ReadySection({ dossier }: { dossier: Dossier }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = dossier.status === 'ready';

  const toggle = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.post<Dossier>(
        `/api/dossiers/${dossier.id}/${ready ? 'draft' : 'ready'}`,
        {},
      );
      queryClient.setQueryData(dossierQuery(dossier.id).queryKey, updated);
      await queryClient.invalidateQueries({ queryKey: ['documents', 'dossiers'] });
      // « Dossier prêt » on its application follows the dossier's status.
      await queryClient.invalidateQueries({ queryKey: ['applications'] });
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card aria-labelledby="dossier-ready-title">
      <div className="flex flex-col gap-3">
        <h2 id="dossier-ready-title" className="text-lg font-semibold">
          {t('documents.dossier.ready.title')}
        </h2>
        <p className="text-sm">
          {ready ? t('documents.dossier.ready.readyHint') : t('documents.dossier.ready.draftHint')}
        </p>
        {error ? <Alert tone="error">{error}</Alert> : null}
        <Button
          className="self-start"
          {...(ready ? { variant: 'secondary' as const } : {})}
          loading={busy}
          onClick={() => void toggle()}
        >
          {ready ? t('documents.dossier.ready.unmark') : t('documents.dossier.ready.mark')}
        </Button>
      </div>
    </Card>
  );
}

/**
 * The application of the dossier (phase 5 plan, section 6): followed once, from here; nothing is
 * sent from here.
 */
function ApplicationSection({ dossier }: { dossier: Dossier }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const list = useQuery(applicationsQuery(dossier.id));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const application = list.data?.applications[0];

  const follow = async () => {
    setBusy(true);
    setError(null);
    try {
      const created = await api.post<Application>(`/api/dossiers/${dossier.id}/application`, {});
      queryClient.setQueryData(applicationQuery(created.id).queryKey, created);
      await queryClient.invalidateQueries({ queryKey: ['applications', 'list'] });
      await navigate({
        to: '/applications/$applicationId',
        params: { applicationId: created.id },
      });
    } catch (caught) {
      setError(errorMessage(t, caught));
      setBusy(false);
    }
  };

  return (
    <Card aria-labelledby="dossier-application-title">
      <div className="flex flex-col gap-3">
        <h2 id="dossier-application-title" className="text-lg font-semibold">
          {t('applications.follow.title')}
        </h2>
        {list.isError ? <Alert tone="error">{errorMessage(t, list.error)}</Alert> : null}
        {error ? <Alert tone="error">{error}</Alert> : null}
        {application ? (
          <>
            <p className="text-sm">
              {t('applications.follow.status', {
                status: t(`applications.statuses.${application.status}`),
              })}
            </p>
            <Link
              to="/applications/$applicationId"
              params={{ applicationId: application.id }}
              className="self-start font-semibold text-accent underline underline-offset-4"
            >
              {t('applications.follow.open')}
            </Link>
          </>
        ) : list.isSuccess ? (
          <>
            <p className="text-sm">{t('applications.follow.intro')}</p>
            <Button className="self-start" loading={busy} onClick={() => void follow()}>
              {t('applications.follow.action')}
            </Button>
          </>
        ) : null}
      </div>
    </Card>
  );
}

/**
 * The writing by Claude (ADR 0022), on demand: the letter and the mail from the facts of the
 * profile, every sentence checked (ADR 0021). Without AI, the template versions stay.
 */
function WritingSection({ dossier }: { dossier: Dossier }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The language of the announcement by default (decision D3); Mehdi may choose another.
  const [language, setLanguage] = useState<DocumentLanguage>(dossier.offerLanguage);
  const writing = dossier.writing;
  const written = dossier.letter.version.origin === 'claude';

  const write = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.post<Dossier>(`/api/dossiers/${dossier.id}/write`, { language });
      queryClient.setQueryData(dossierQuery(dossier.id).queryKey, updated);
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card aria-labelledby="dossier-writing-title">
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="dossier-writing-title" className="text-lg font-semibold">
            {t('documents.dossier.writing.title')}
          </h2>
          <p className="text-sm text-muted">{t('documents.dossier.writing.intro')}</p>
        </div>
        {error ? <Alert tone="error">{error}</Alert> : null}
        {writing.status === 'failed' && writing.error ? (
          <Alert tone="error">{t(`documents.dossier.writing.failed.${writing.error}`)}</Alert>
        ) : null}
        {pending(dossier) ? (
          <p role="status" className="flex items-center gap-2 text-sm text-muted">
            <Spinner />
            {t('documents.dossier.writing.running')}
          </p>
        ) : (
          <>
            {written && writing.status === 'idle' ? (
              <p className="text-sm">{t('documents.dossier.writing.done')}</p>
            ) : null}
            {written && dossier.cv.content.language !== dossier.letter.content.language ? (
              <p className="text-sm">{t('documents.dossier.writing.cvNotTranslated')}</p>
            ) : null}
            {dossier.offerLanguage !== 'fr' ? (
              <p className="text-sm">
                {t('documents.dossier.writing.offerLanguage', {
                  language: t(`documents.dossier.writing.languages.${dossier.offerLanguage}`),
                })}
              </p>
            ) : null}
            <SelectField
              label={t('documents.dossier.writing.language')}
              value={language}
              onChange={(event) => setLanguage(event.target.value as DocumentLanguage)}
              options={documentLanguages.map((code) => ({
                value: code,
                label: t(`documents.dossier.writing.languages.${code}`),
              }))}
              className="w-full max-w-xs"
            />
            <Button className="self-start" loading={busy} onClick={() => void write()}>
              {written
                ? t('documents.dossier.writing.again')
                : t('documents.dossier.writing.action')}
            </Button>
          </>
        )}
      </div>
    </Card>
  );
}

/**
 * The dossier of an offer (phase 4 plan, section 5): the CV adapted to the offer, the letter and
 * the mail, written without AI from the facts of the profile; each downloads or copies as it is.
 */
export function DossierPage() {
  const { t } = useTranslation();
  const { dossierId } = useParams({ strict: false });
  const id = dossierId ?? '';
  // While Claude writes, the dossier is read again every few seconds.
  const query = useQuery({
    ...dossierQuery(id),
    enabled: id !== '',
    refetchInterval: (state) => (pending(state.state.data) ? 2000 : false),
  });
  // The name signs the copied mail: read in Mehdi's own browser, never sent to the AI.
  const identity = useQuery(identityQuery);
  const dossier = query.data;
  const queryClient = useQueryClient();
  // One document corrected at a time, its lines in place of its preview.
  const [correcting, setCorrecting] = useState<'cv' | 'letter' | 'mail' | null>(null);
  const reload = () => queryClient.invalidateQueries({ queryKey: dossierQuery(id).queryKey });

  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/documents"
        className="text-sm font-medium text-accent underline underline-offset-4"
      >
        {t('documents.back')}
      </Link>
      {query.isPending && id !== '' ? (
        <p role="status" className="flex items-center gap-2 text-muted">
          <Spinner />
          {t('common.loading')}
        </p>
      ) : null}
      {query.isError ? <Alert tone="error">{errorMessage(t, query.error)}</Alert> : null}
      {dossier
        ? (() => {
            const letterWords = wordCount(
              dossier.letter.content.paragraphs.flatMap((paragraph) =>
                paragraph.lines.map((line) => line.text),
              ),
            );
            const signature = identity.data?.fullName?.trim() || null;
            const mail = mailText(dossier.mail.content, signature);
            const letterBlocked = blockedLines(
              dossier.letter.content.paragraphs.flatMap((paragraph) => paragraph.lines),
            ).length;
            const mailBlocked = blockedLines(dossier.mail.content.lines).length;
            const cv = dossier.cv.content;
            const cvLines = [
              cv.title,
              ...(cv.summary ? [cv.summary] : []),
              ...cv.sections.flatMap((section) =>
                section.entries.flatMap((entry) => [
                  ...(entry.heading.text ? [entry.heading] : []),
                  ...entry.lines,
                ]),
              ),
            ];
            const cvBlocked = blockedLines(cvLines).length;
            const { facts, skills } = dossier.relevance;
            return (
              <>
                <div className="flex flex-col gap-2">
                  <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
                    {t('documents.dossier.title', { title: dossier.offerTitle })}
                  </h1>
                  <p className="text-muted">
                    {[
                      dossier.offerCompany,
                      t(`documents.statuses.${dossier.status}`),
                      t('documents.dossier.preparedAt', {
                        date: formatDateTime(dossier.createdAt),
                      }),
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <p className="text-sm">{t('documents.dossier.hint')}</p>
                  {dossier.offerId ? (
                    <Link
                      to="/offers/$offerId"
                      params={{ offerId: dossier.offerId }}
                      className="text-sm font-semibold text-accent underline underline-offset-4"
                    >
                      {t('documents.dossier.toOffer')}
                    </Link>
                  ) : (
                    <p className="text-sm text-muted">{t('documents.dossier.offerGone')}</p>
                  )}
                </div>

                <Card aria-labelledby="dossier-cv-title">
                  <div className="flex flex-col gap-3">
                    <h2 id="dossier-cv-title" className="text-lg font-semibold">
                      {t('documents.dossier.cvTitle', { job: dossier.targetJob })}
                    </h2>
                    <p className="text-sm text-muted">
                      {facts + skills > 0
                        ? t('documents.dossier.relevance', {
                            facts: t('documents.dossier.facts', { count: facts }),
                            skills: t('documents.dossier.skills', { count: skills }),
                          })
                        : t('documents.dossier.relevanceNone')}
                    </p>
                    {cvBlocked > 0 ? (
                      <Alert tone="info">
                        {t('documents.dossier.blocked.cv', { count: cvBlocked })}
                      </Alert>
                    ) : null}
                    {/* A blocked line never leaves in a file: then the version without AI. */}
                    <Downloads
                      documentId={dossier.cv.documentId}
                      version={cvBlocked > 0 ? 1 : dossier.cv.version.number}
                      labels={
                        cvBlocked > 0
                          ? {
                              pdf: t('documents.dossier.download.cvTemplatePdf'),
                              docx: t('documents.dossier.download.cvTemplateDocx'),
                            }
                          : {
                              pdf: t('documents.dossier.download.cvPdf'),
                              docx: t('documents.dossier.download.cvDocx'),
                            }
                      }
                    />
                    <Button
                      variant="secondary"
                      className="self-start"
                      onClick={() => setCorrecting(correcting === 'cv' ? null : 'cv')}
                    >
                      {correcting === 'cv'
                        ? t('documents.dossier.edit.close')
                        : t('documents.dossier.edit.cv')}
                    </Button>
                    {correcting === 'cv' ? (
                      <LineEditor
                        documentId={dossier.cv.documentId}
                        version={dossier.cv.version.number}
                        lines={cvLines}
                        fixed={[cv.title.key]}
                        onSaved={reload}
                      />
                    ) : (
                      <CvPreview content={dossier.cv.content} />
                    )}
                    <DocumentVersions
                      documentId={dossier.cv.documentId}
                      current={dossier.cv.version.number}
                      content={dossier.cv.content}
                      onRestored={reload}
                    />
                  </div>
                </Card>

                <WritingSection dossier={dossier} />

                <Card aria-labelledby="dossier-letter-title">
                  <div className="flex flex-col gap-3">
                    <h2 id="dossier-letter-title" className="text-lg font-semibold">
                      {t('documents.dossier.letterTitle')}
                    </h2>
                    <p className="text-sm text-muted">
                      {t('documents.dossier.letterWords', { count: letterWords })}
                    </p>
                    {letterBlocked > 0 ? (
                      <Alert tone="info">
                        {t('documents.dossier.blocked.letter', { count: letterBlocked })}
                      </Alert>
                    ) : null}
                    {/* A blocked line never leaves in a file: then the version without AI. */}
                    <Downloads
                      documentId={dossier.letter.documentId}
                      version={letterBlocked > 0 ? 1 : dossier.letter.version.number}
                      labels={
                        letterBlocked > 0
                          ? {
                              pdf: t('documents.dossier.download.templatePdf'),
                              docx: t('documents.dossier.download.templateDocx'),
                            }
                          : {
                              pdf: t('documents.dossier.download.letterPdf'),
                              docx: t('documents.dossier.download.letterDocx'),
                            }
                      }
                    />
                    <p className="text-sm text-muted">{t('documents.downloadHint')}</p>
                    <Button
                      variant="secondary"
                      className="self-start"
                      onClick={() => setCorrecting(correcting === 'letter' ? null : 'letter')}
                    >
                      {correcting === 'letter'
                        ? t('documents.dossier.edit.close')
                        : t('documents.dossier.edit.letter')}
                    </Button>
                    {correcting === 'letter' ? (
                      <LineEditor
                        documentId={dossier.letter.documentId}
                        version={dossier.letter.version.number}
                        lines={[
                          dossier.letter.content.subject,
                          ...(dossier.letter.content.recipient
                            ? [dossier.letter.content.recipient]
                            : []),
                          ...dossier.letter.content.paragraphs.flatMap(
                            (paragraph) => paragraph.lines,
                          ),
                        ]}
                        fixed={[dossier.letter.content.subject.key]}
                        onSaved={reload}
                      />
                    ) : (
                      <LetterPreview content={dossier.letter.content} />
                    )}
                    <DocumentVersions
                      documentId={dossier.letter.documentId}
                      current={dossier.letter.version.number}
                      content={dossier.letter.content}
                      onRestored={reload}
                    />
                  </div>
                </Card>

                <Card aria-labelledby="dossier-mail-title">
                  <div className="flex flex-col gap-3">
                    <h2 id="dossier-mail-title" className="text-lg font-semibold">
                      {t('documents.dossier.mailTitle')}
                    </h2>
                    <p className="text-sm text-muted">
                      {t('documents.dossier.mailWords', { count: wordCount(mail.split('\n')) })}
                    </p>
                    <div className="flex flex-col gap-1">
                      <p className="text-sm font-semibold">{t('documents.dossier.subject')}</p>
                      <p className="text-sm">{dossier.mail.content.subject.text}</p>
                    </div>
                    {mailBlocked > 0 ? (
                      <Alert tone="info">
                        {t('documents.dossier.blocked.mail', { count: mailBlocked })}
                      </Alert>
                    ) : null}
                    <Button
                      variant="secondary"
                      className="self-start"
                      onClick={() => setCorrecting(correcting === 'mail' ? null : 'mail')}
                    >
                      {correcting === 'mail'
                        ? t('documents.dossier.edit.close')
                        : t('documents.dossier.edit.mail')}
                    </Button>
                    {correcting === 'mail' ? (
                      <LineEditor
                        documentId={dossier.mail.documentId}
                        version={dossier.mail.version.number}
                        lines={[dossier.mail.content.subject, ...dossier.mail.content.lines]}
                        fixed={[dossier.mail.content.subject.key]}
                        onSaved={reload}
                      />
                    ) : (
                      <MailPreview content={dossier.mail.content} name={signature} />
                    )}
                    <DocumentVersions
                      documentId={dossier.mail.documentId}
                      current={dossier.mail.version.number}
                      content={dossier.mail.content}
                      onRestored={reload}
                    />
                    {mailBlocked === 0 ? (
                      <div className="flex flex-wrap gap-3">
                        <CopyButton
                          text={dossier.mail.content.subject.text}
                          label={t('documents.dossier.copySubject')}
                        />
                        <CopyButton text={mail} label={t('documents.dossier.copyMail')} />
                      </div>
                    ) : null}
                  </div>
                </Card>

                <ReadySection dossier={dossier} />
                <ApplicationSection dossier={dossier} />
              </>
            );
          })()
        : null}
    </div>
  );
}

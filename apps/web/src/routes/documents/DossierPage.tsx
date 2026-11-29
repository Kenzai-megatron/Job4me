import { formatDateTime } from '@job4me/i18n';
import { Alert, Card, Spinner } from '@job4me/ui';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { dossierQuery } from '../../api/documents';
import { identityQuery } from '../../api/profile';
import { errorMessage } from '../../components/errors';
import { CopyButton, CvPreview, Downloads, LetterPreview, mailText, wordCount } from './preview';

/**
 * The dossier of an offer (phase 4 plan, section 5): the CV adapted to the offer, the letter and
 * the mail, written without AI from the facts of the profile; each downloads or copies as it is.
 */
export function DossierPage() {
  const { t } = useTranslation();
  const { dossierId } = useParams({ strict: false });
  const id = dossierId ?? '';
  const query = useQuery({ ...dossierQuery(id), enabled: id !== '' });
  // The name signs the copied mail: read in Mehdi's own browser, never sent to the AI.
  const identity = useQuery(identityQuery);
  const dossier = query.data;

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
            const mail = mailText(dossier.mail.content, identity.data?.fullName?.trim() || null);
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
                    <Downloads
                      documentId={dossier.cv.documentId}
                      version={dossier.cv.version.number}
                      labels={{
                        pdf: t('documents.dossier.download.cvPdf'),
                        docx: t('documents.dossier.download.cvDocx'),
                      }}
                    />
                    <CvPreview content={dossier.cv.content} />
                  </div>
                </Card>

                <Card aria-labelledby="dossier-letter-title">
                  <div className="flex flex-col gap-3">
                    <h2 id="dossier-letter-title" className="text-lg font-semibold">
                      {t('documents.dossier.letterTitle')}
                    </h2>
                    <p className="text-sm text-muted">
                      {t('documents.dossier.letterWords', { count: letterWords })}
                    </p>
                    <Downloads
                      documentId={dossier.letter.documentId}
                      version={dossier.letter.version.number}
                      labels={{
                        pdf: t('documents.dossier.download.letterPdf'),
                        docx: t('documents.dossier.download.letterDocx'),
                      }}
                    />
                    <p className="text-sm text-muted">{t('documents.downloadHint')}</p>
                    <LetterPreview content={dossier.letter.content} />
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
                    <p className="whitespace-pre-line rounded-md border border-line p-3 text-sm">
                      {mail}
                    </p>
                    <div className="flex flex-wrap gap-3">
                      <CopyButton
                        text={dossier.mail.content.subject.text}
                        label={t('documents.dossier.copySubject')}
                      />
                      <CopyButton text={mail} label={t('documents.dossier.copyMail')} />
                    </div>
                  </div>
                </Card>
              </>
            );
          })()
        : null}
    </div>
  );
}

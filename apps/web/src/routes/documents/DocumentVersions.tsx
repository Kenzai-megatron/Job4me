import type { DocumentContent, DocumentLine, DocumentVersion } from '@job4me/contracts';
import { formatDateTime } from '@job4me/i18n';
import { Alert, Button } from '@job4me/ui';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../api/client';
import { documentVersionsQuery } from '../../api/documents';
import { errorMessage } from '../../components/errors';

/** Every line of a document by its key: what a comparison reads. */
function linesOf(content: DocumentContent): Map<string, string> {
  const lines: DocumentLine[] =
    content.kind === 'cv'
      ? [
          content.title,
          ...(content.summary ? [content.summary] : []),
          ...content.sections.flatMap((section) =>
            section.entries.flatMap((entry) => [entry.heading, ...entry.lines]),
          ),
        ]
      : content.kind === 'letter'
        ? [
            content.subject,
            ...(content.recipient ? [content.recipient] : []),
            ...content.paragraphs.flatMap((paragraph) => paragraph.lines),
          ]
        : [content.subject, ...content.lines];
  return new Map(lines.filter((line) => line.text).map((line) => [line.key, line.text]));
}

export interface Change {
  kind: 'added' | 'removed' | 'changed';
  before: string | null;
  after: string | null;
}

/** What changed from an earlier version to the current one, line by line. */
export function compareVersions(before: DocumentContent, after: DocumentContent): Change[] {
  const old = linesOf(before);
  const current = linesOf(after);
  const changes: Change[] = [];
  for (const [key, text] of current) {
    const previous = old.get(key);
    if (previous === undefined) changes.push({ kind: 'added', before: null, after: text });
    else if (previous !== text) changes.push({ kind: 'changed', before: previous, after: text });
  }
  for (const [key, text] of old) {
    if (!current.has(key)) changes.push({ kind: 'removed', before: text, after: null });
  }
  return changes;
}

/**
 * The versions of a dossier's document (phase 4 plan, section 7): each one compared with the
 * current version, and brought back as a new version if Mehdi wants it.
 */
export function DocumentVersions({
  documentId,
  current,
  content,
  onRestored,
}: {
  documentId: string;
  current: number;
  content: DocumentContent;
  onRestored: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const versions = useQuery(documentVersionsQuery(documentId));
  const [comparing, setComparing] = useState<{ number: number; changes: Change[] } | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const list = versions.data?.versions ?? [];
  // A correction, a writing or a version brought back changes the current one: read the list again.
  const { refetch } = versions;
  useEffect(() => {
    void refetch();
  }, [current, refetch]);

  const compare = async (number: number) => {
    setBusy(number);
    setError(null);
    try {
      const version = await api.get<DocumentVersion>(
        `/api/documents/${documentId}/versions/${number}`,
      );
      setComparing({ number, changes: compareVersions(version.content, content) });
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(null);
    }
  };

  const restore = async (number: number) => {
    setBusy(number);
    setError(null);
    try {
      await api.post(`/api/documents/${documentId}/restore`, { version: current, from: number });
      setComparing(null);
      await versions.refetch();
      await onRestored();
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(null);
    }
  };

  if (list.length < 2) return null;
  return (
    <details className="rounded-md border border-line p-3 text-sm">
      <summary className="cursor-pointer font-semibold">
        {t('documents.versions.title', { count: list.length })}
      </summary>
      <div className="mt-3 flex flex-col gap-3">
        {error ? <Alert tone="error">{error}</Alert> : null}
        <ul className="flex flex-col divide-y divide-line">
          {[...list].reverse().map((version) => (
            <li key={version.number} className="flex flex-col gap-2 py-2">
              <span>
                {t('documents.versionLine', {
                  version: version.number,
                  date: formatDateTime(version.createdAt),
                  origin: t(`documents.origins.${version.origin}`),
                })}
                {version.number === current ? ` · ${t('documents.versions.current')}` : ''}
              </span>
              {version.number === current ? null : (
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    disabled={busy !== null}
                    aria-label={t('documents.versions.compareLabel', { version: version.number })}
                    onClick={() => void compare(version.number)}
                  >
                    {t('documents.versions.compare')}
                  </Button>
                  <Button
                    variant="secondary"
                    loading={busy === version.number}
                    disabled={busy !== null}
                    aria-label={t('documents.versions.restoreLabel', { version: version.number })}
                    onClick={() => void restore(version.number)}
                  >
                    {t('documents.versions.restore')}
                  </Button>
                </div>
              )}
              {comparing?.number === version.number ? (
                comparing.changes.length === 0 ? (
                  <p className="text-muted">{t('documents.versions.same')}</p>
                ) : (
                  <ul className="flex flex-col gap-1">
                    {comparing.changes.map((change, index) => (
                      <li key={index}>
                        <span className="font-semibold">
                          {t(`documents.versions.${change.kind}`)}
                        </span>
                        {change.kind === 'changed'
                          ? ` ${t('documents.versions.fromTo', { before: change.before, after: change.after })}`
                          : ` ${change.after ?? change.before ?? ''}`}
                      </li>
                    ))}
                  </ul>
                )
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}

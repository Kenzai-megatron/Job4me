import type { DocumentLine } from '@job4me/contracts';
import { Alert, Button, TextAreaField } from '@job4me/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { api } from '../../api/client';
import { errorMessage } from '../../components/errors';
import { LineText } from './preview';

/** The first words of a line, to name its buttons. */
const start = (text: string) => (text.length > 40 ? `${text.slice(0, 40)}…` : text);

/**
 * Correcting a letter or a mail by hand (ADR 0021): each line with « Modifier » and « Retirer »,
 * a blocked one with its reason. Mehdi's own words replace it, marked « à la main », never
 * blocked; every correction is a new version of the document.
 */
export function LineEditor({
  documentId,
  version,
  lines,
  fixed,
  onSaved,
}: {
  documentId: string;
  version: number;
  lines: readonly DocumentLine[];
  /** The keys that can be changed but not taken out (the subject). */
  fixed: readonly string[];
  onSaved: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (key: string, text: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await api.put(`/api/documents/${documentId}/lines`, { version, key, text });
      setEditing(null);
      await onSaved();
    } catch (caught) {
      setError(errorMessage(t, caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-muted">{t('documents.dossier.edit.hint')}</p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <ul className="flex flex-col divide-y divide-line">
        {lines.map((line) => (
          <li key={line.key} className="flex flex-col gap-2 py-2">
            {editing === line.key ? (
              <>
                <TextAreaField
                  label={t('documents.dossier.edit.label')}
                  value={draft}
                  maxLength={1200}
                  onChange={(event) => setDraft(event.target.value)}
                />
                <div className="flex flex-wrap gap-2">
                  <Button
                    loading={busy}
                    disabled={!draft.trim()}
                    onClick={() => void save(line.key, draft.trim())}
                  >
                    {t('documents.dossier.edit.save')}
                  </Button>
                  <Button variant="secondary" onClick={() => setEditing(null)}>
                    {t('documents.dossier.edit.cancel')}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm">
                  <LineText line={line} />
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    aria-label={t('documents.dossier.edit.editLine', { start: start(line.text) })}
                    disabled={busy}
                    onClick={() => {
                      setDraft(line.text);
                      setEditing(line.key);
                    }}
                  >
                    {t('documents.dossier.edit.edit')}
                  </Button>
                  {fixed.includes(line.key) ? null : (
                    <Button
                      variant="secondary"
                      aria-label={t('documents.dossier.edit.removeLine', {
                        start: start(line.text),
                      })}
                      disabled={busy}
                      onClick={() => void save(line.key, null)}
                    >
                      {t('documents.dossier.edit.remove')}
                    </Button>
                  )}
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

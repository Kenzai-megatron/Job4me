import {
  type CvContent,
  type DocumentExportFormat,
  documentExportFormats,
  type LetterContent,
  type MailContent,
} from '@job4me/contracts';
import { Button } from '@job4me/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

// How the documents read on screen before their PDF and DOCX (phase 4 plan, section 7): the same
// lines as the export, read the same way. The identity is not here: the export adds it.

/** The CV: every line from the profile. */
export function CvPreview({ content }: { content: CvContent }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-xl font-bold">{content.title.text}</p>
        {content.summary ? <p className="text-sm">{content.summary.text}</p> : null}
      </div>
      {content.sections.map((section) => (
        <section key={section.kind} aria-label={t(`documents.sections.${section.kind}`)}>
          <h3 className="mb-2 border-b border-line pb-1 text-sm font-semibold uppercase tracking-wide">
            {t(`documents.sections.${section.kind}`)}
          </h3>
          <ul className="flex flex-col gap-2">
            {section.entries.map((entry) => (
              <li key={entry.key} className="flex flex-col gap-1">
                {entry.heading.text ? (
                  <p className="font-semibold">
                    {entry.heading.text}
                    {entry.meta ? (
                      <span className="font-normal text-muted">{` · ${entry.meta}`}</span>
                    ) : null}
                  </p>
                ) : null}
                {entry.lines.length > 0 ? (
                  <ul className="list-disc ps-5 text-sm">
                    {entry.lines.map((line) => (
                      <li key={line.key}>{line.text}</li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The letter, as its PDF reads it: the proofs as a list, the profile line by line, prose else. */
export function LetterPreview({ content }: { content: LetterContent }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col gap-3 text-sm">
      {content.recipient ? <p className="font-semibold">{content.recipient.text}</p> : null}
      <p className="font-semibold">
        {t('documents.dossier.subjectLine', { subject: content.subject.text })}
      </p>
      {content.paragraphs.map((paragraph) => {
        if (paragraph.key === 'proofs') {
          return (
            <div key={paragraph.key} className="flex flex-col gap-1">
              {paragraph.lines
                .filter((line) => !line.key.startsWith('fact:'))
                .map((line) => (
                  <p key={line.key}>{line.text}</p>
                ))}
              <ul className="list-disc ps-5">
                {paragraph.lines
                  .filter((line) => line.key.startsWith('fact:'))
                  .map((line) => (
                    <li key={line.key}>{line.text}</li>
                  ))}
              </ul>
            </div>
          );
        }
        if (paragraph.key === 'profile') {
          return (
            <div key={paragraph.key} className="flex flex-col gap-1">
              {paragraph.lines.map((line) => (
                <p key={line.key}>{line.text}</p>
              ))}
            </div>
          );
        }
        return <p key={paragraph.key}>{paragraph.lines.map((line) => line.text).join(' ')}</p>;
      })}
    </div>
  );
}

/** The mail as it is pasted: a blank line between its parts, the identity's name at the end. */
export function mailText(content: MailContent, name: string | null): string {
  const breaks = new Set(['application', 'attachments', 'signoff']);
  const parts: string[] = [];
  for (const line of content.lines) {
    if (breaks.has(line.key) && parts.length > 0) parts.push('');
    parts.push(line.text);
  }
  if (name) parts.push(name);
  return parts.join('\n');
}

/** The words of a document, as a recruiter counts them. */
export function wordCount(texts: readonly string[]): number {
  return texts.join(' ').split(/\s+/u).filter(Boolean).length;
}

/** The download links of a version: rendered on demand, the identity in the header. */
export function Downloads({
  documentId,
  version,
  labels,
}: {
  documentId: string;
  version: number;
  labels: Record<DocumentExportFormat, string>;
}) {
  return (
    <div className="flex flex-wrap gap-3">
      {documentExportFormats.map((format) => (
        <a
          key={format}
          href={`/api/documents/${documentId}/export?format=${format}&version=${version}`}
          download
          className="inline-flex min-h-11 items-center rounded-md border border-line-strong px-4 font-semibold text-accent hover:bg-accent-soft"
        >
          {labels[format]}
        </a>
      ))}
    </div>
  );
}

/** Copies a text, then says so for a moment. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <Button variant="secondary" onClick={() => void copy()}>
      {copied ? t('common.copied') : label}
    </Button>
  );
}

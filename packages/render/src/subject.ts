import type { LetterContent } from '@job4me/contracts';
import { labelsOf } from '@job4me/documents';

/** « Objet : … », « Betreft: … », « Subject: … »: French puts a space before the colon. */
export function subjectLine(content: LetterContent): string {
  const label = labelsOf(content.language).formulas.subjectLabel;
  return `${label}${content.language === 'fr' ? ' :' : ':'} ${content.subject.text}`;
}

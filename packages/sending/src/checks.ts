import type {
  CvContent,
  DocumentLanguage,
  DocumentLine,
  LetterContent,
  MailContent,
} from '@job4me/contracts';

// The final check of the pieces (ADR 0024), on the current versions, before every sending: the
// dossier ready, no blocked line, the right language, the employer's name in the letter and the
// job's title in the subjects of the letter and the mail.

export type DocumentProblem =
  'not_ready' | 'blocked_line' | 'language' | 'title_missing' | 'company_missing';

export interface DossierPieces {
  status: 'draft' | 'ready';
  language: DocumentLanguage;
  offerTitle: string;
  offerCompany: string | null;
  cv: CvContent;
  letter: LetterContent;
  mail: MailContent;
}

function cvLines(cv: CvContent): DocumentLine[] {
  return [
    cv.title,
    ...(cv.summary ? [cv.summary] : []),
    ...cv.sections.flatMap((section) =>
      section.entries.flatMap((entry) => [entry.heading, ...entry.lines]),
    ),
  ];
}

function letterLines(letter: LetterContent): DocumentLine[] {
  return [
    ...(letter.recipient ? [letter.recipient] : []),
    letter.subject,
    ...letter.paragraphs.flatMap((paragraph) => paragraph.lines),
  ];
}

function mailLines(mail: MailContent): DocumentLine[] {
  return [mail.subject, ...mail.lines];
}

/** Compared without case, accents or punctuation spacing: « Data Analyst (H/F/X) » matches. */
function normalized(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function mentions(lines: readonly DocumentLine[], value: string): boolean {
  const wanted = normalized(value);
  return lines.some((line) => normalized(line.text).includes(wanted));
}

/** What stands in the way of sending this dossier; empty when nothing does. */
export function checkPieces(pieces: DossierPieces): DocumentProblem[] {
  const problems: DocumentProblem[] = [];
  if (pieces.status !== 'ready') problems.push('not_ready');
  const letter = letterLines(pieces.letter);
  const mail = mailLines(pieces.mail);
  const all = [...cvLines(pieces.cv), ...letter, ...mail];
  if (all.some((line) => line.check?.status === 'blocked')) problems.push('blocked_line');
  if (
    [pieces.cv.language, pieces.letter.language, pieces.mail.language].some(
      (language) => language !== pieces.language,
    )
  ) {
    problems.push('language');
  }
  if (!mentions(letter, pieces.offerTitle) || !mentions(mail, pieces.offerTitle)) {
    problems.push('title_missing');
  }
  // The letter names the employer (its recipient line); the mail may leave it to the letter.
  const company = pieces.offerCompany?.trim();
  if (company && company !== '?' && !mentions(letter, company)) problems.push('company_missing');
  return problems;
}

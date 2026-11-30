export { renderCvDocx } from './docx';
export { type DocumentHeader, headerOf, letterDate } from './header';
export { renderLetterDocx } from './letter-docx';
export { renderLetterPdf } from './letter-pdf';
export { countPages, renderCvPdf } from './pdf';
export { subjectLine } from './subject';

/** « CV - Comptable (H F X).pdf »: no control character, nothing a file system refuses. */
export function fileName(name: string, format: 'pdf' | 'docx'): string {
  const clean = [...name]
    .map((char) => ((char.codePointAt(0) ?? 0) < 32 || '\\/:*?"<>|'.includes(char) ? ' ' : char))
    .join('')
    // A title from an offer may carry direction overrides or invisible marks that disguise a
    // name (« CV - fdp.exe »): removed (review of phase 5, finding 2).
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return `${clean || 'document'}.${format}`;
}

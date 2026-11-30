import type { DocumentLanguage, Identity } from '@job4me/contracts';
import { labelsOf } from '@job4me/documents';

// The header of a document (phase 4 plan, section 4; ADR 0020): the identity, encrypted at rest,
// is inserted here at export, never written into the document nor sent to the AI.

export interface DocumentHeader {
  name: string | null;
  /** E-mail, phone, commune: what the identity holds. */
  contacts: string[];
  /** « Permis B », when Mehdi asked for it on a CV. */
  licences: string | null;
}

export function headerOf(
  identity: Identity,
  options: { licences: boolean; language: DocumentLanguage },
): DocumentHeader {
  const licences =
    options.licences && identity.drivingLicences.length > 0
      ? labelsOf(options.language).licences(identity.drivingLicences)
      : null;
  return {
    name: identity.fullName?.trim() || null,
    contacts: [identity.email, identity.phone, identity.commune].flatMap((value) =>
      value?.trim() ? [value.trim()] : [],
    ),
    licences,
  };
}

/** « Bruxelles, le 1er décembre 2026 », the day of the export in Brussels, in the letter's language. */
export function letterDate(commune: string | null, now: Date, language: DocumentLanguage): string {
  const formulas = labelsOf(language).formulas;
  const date = new Intl.DateTimeFormat(formulas.locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Brussels',
  }).format(now);
  return formulas.dateLine(commune?.trim() || null, date);
}

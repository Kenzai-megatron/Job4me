import type { CvContent, Identity } from '@job4me/contracts';
import { labelsOf } from '@job4me/documents';

// The header of a document (phase 4 plan, section 4; ADR 0020): the identity, encrypted at rest,
// is inserted here at export, never written into the document nor sent to the AI.

export interface DocumentHeader {
  name: string | null;
  /** E-mail, phone, commune: what the identity holds. */
  contacts: string[];
  /** « Permis B », when Mehdi asked for it. */
  licences: string | null;
}

export function headerOf(identity: Identity, content: CvContent): DocumentHeader {
  const licences =
    content.header.licences && identity.drivingLicences.length > 0
      ? labelsOf(content.language).licences(identity.drivingLicences)
      : null;
  return {
    name: identity.fullName?.trim() || null,
    contacts: [identity.email, identity.phone, identity.commune].flatMap((value) =>
      value?.trim() ? [value.trim()] : [],
    ),
    licences,
  };
}

import {
  type CvContent,
  cvContentSchema,
  type DocumentLanguage,
  type LetterContent,
  letterContentSchema,
  type MailContent,
  mailContentSchema,
} from '@job4me/contracts';
import { and, eq, schema, type Transaction } from '@job4me/db';

// The pieces of a dossier as they stand: the current version of its CV, letter and mail. The
// final check reads them, and the queue renders the attachments from them (ADR 0024).

interface Piece<T> {
  documentId: string;
  version: number;
  content: T;
}

export interface Pieces {
  status: 'draft' | 'ready';
  language: DocumentLanguage;
  cv: Piece<CvContent>;
  letter: Piece<LetterContent>;
  mail: Piece<MailContent>;
}

export async function loadPieces(
  tx: Transaction,
  userId: string,
  dossierId: string,
): Promise<Pieces | null> {
  const [dossier] = await tx
    .select({ status: schema.dossiers.status, language: schema.dossiers.language })
    .from(schema.dossiers)
    .where(and(eq(schema.dossiers.id, dossierId), eq(schema.dossiers.userId, userId)));
  if (!dossier) return null;
  const rows = await tx
    .select({
      documentId: schema.documents.id,
      kind: schema.documents.kind,
      version: schema.documents.currentVersion,
      content: schema.documentVersions.content,
    })
    .from(schema.documents)
    .innerJoin(
      schema.documentVersions,
      and(
        eq(schema.documentVersions.documentId, schema.documents.id),
        eq(schema.documentVersions.number, schema.documents.currentVersion),
      ),
    )
    .where(and(eq(schema.documents.dossierId, dossierId), eq(schema.documents.userId, userId)));
  const of = (kind: string) => rows.find((row) => row.kind === kind);
  const cv = of('cv');
  const letter = of('letter');
  const mail = of('mail');
  if (!cv || !letter || !mail) return null;
  return {
    status: dossier.status === 'ready' ? 'ready' : 'draft',
    language: dossier.language as DocumentLanguage,
    cv: {
      documentId: cv.documentId,
      version: cv.version,
      content: cvContentSchema.parse(cv.content),
    },
    letter: {
      documentId: letter.documentId,
      version: letter.version,
      content: letterContentSchema.parse(letter.content),
    },
    mail: {
      documentId: mail.documentId,
      version: mail.version,
      content: mailContentSchema.parse(mail.content),
    },
  };
}

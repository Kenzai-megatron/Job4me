import type { LetterContent } from '@job4me/contracts';
import { AlignmentType, Document, Packer, Paragraph, TextRun } from 'docx';
import { ACCENT, INK, MUTED, pt } from './docx';
import type { DocumentHeader } from './header';
import { subjectLine } from './subject';
import { paragraphLayout } from './letter-pdf';

// The DOCX of a cover letter (phase 4 plan, section 7; ADR 0020), from the same version as its
// PDF, in Calibri (decision D6): Mehdi can retouch it in a word processor.

function paragraphsOf(paragraph: LetterContent['paragraphs'][number]): Paragraph[] {
  const layout = paragraphLayout(paragraph.key);
  if (layout === 'prose') {
    return [
      new Paragraph({
        spacing: { after: 180 },
        children: [new TextRun({ text: paragraph.lines.map((line) => line.text).join(' ') })],
      }),
    ];
  }
  return paragraph.lines.map(
    (line, index) =>
      new Paragraph({
        ...(layout === 'list' && line.key.startsWith('fact:') ? { bullet: { level: 0 } } : {}),
        spacing: { after: index === paragraph.lines.length - 1 ? 180 : 40 },
        children: [new TextRun({ text: line.text })],
      }),
  );
}

/** The letter of a version as a DOCX, with the identity's header and signature. */
export async function renderLetterDocx(
  content: LetterContent,
  header: DocumentHeader,
  dated: string,
): Promise<Buffer> {
  const accent = content.template === 'modern' ? ACCENT : INK;
  const children: Paragraph[] = [];
  if (header.name) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: header.name, bold: true, size: pt(15), color: accent })],
      }),
    );
  }
  if (header.contacts.length > 0) {
    children.push(
      new Paragraph({
        spacing: { after: 360 },
        children: [new TextRun({ text: header.contacts.join(' · '), color: MUTED, size: pt(9.5) })],
      }),
    );
  }
  if (content.recipient) {
    children.push(
      new Paragraph({
        spacing: { after: 240 },
        children: [new TextRun({ text: content.recipient.text, bold: true })],
      }),
    );
  }
  children.push(
    new Paragraph({
      alignment: AlignmentType.RIGHT,
      spacing: { after: 240 },
      children: [new TextRun({ text: dated })],
    }),
    new Paragraph({
      spacing: { after: 240 },
      children: [new TextRun({ text: subjectLine(content), bold: true, color: accent })],
    }),
    ...content.paragraphs.flatMap(paragraphsOf),
  );
  if (header.name) {
    children.push(
      new Paragraph({
        spacing: { before: 240 },
        children: [new TextRun({ text: header.name, bold: true })],
      }),
    );
  }
  const document = new Document({
    title: content.subject.text,
    creator: 'Job4me',
    styles: {
      default: { document: { run: { font: 'Calibri', size: pt(11), color: INK } } },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 },
          },
        },
        children,
      },
    ],
  });
  return Packer.toBuffer(document);
}

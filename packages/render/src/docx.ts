import type { CvContent, CvEntry, CvSection } from '@job4me/contracts';
import { labelsOf } from '@job4me/documents';
import { BorderStyle, Document, Packer, Paragraph, TextRun } from 'docx';
import type { DocumentHeader } from './header';

// The DOCX of a CV (phase 4 plan, section 7; ADR 0020), from the same version as its PDF: one
// column, standard headings, Calibri (decision D6), the identity's header inserted here. Sizes in
// half-points: nothing under 9 points, no text in a colour close to the page.

export const INK = '1A1A1A';
export const MUTED = '4B5563';
const LINE = 'D1D5DB';
export const ACCENT = '1E3A8A';

export const pt = (points: number) => Math.round(points * 2);

function entryParagraphs(entry: CvEntry, section: CvSection['kind']): Paragraph[] {
  const compact = section !== 'experience' && section !== 'achievements';
  const paragraphs: Paragraph[] = [];
  if (compact) {
    paragraphs.push(
      new Paragraph({
        spacing: { after: 40 },
        children: [
          new TextRun({ text: entry.heading.text, bold: true, size: pt(10.5) }),
          ...(entry.meta
            ? [new TextRun({ text: ` · ${entry.meta}`, color: MUTED, size: pt(10) })]
            : []),
        ],
      }),
    );
  } else {
    if (entry.heading.text) {
      paragraphs.push(
        new Paragraph({
          spacing: { before: 80, after: 0 },
          children: [new TextRun({ text: entry.heading.text, bold: true, size: pt(10.5) })],
        }),
      );
    }
    if (entry.meta) {
      paragraphs.push(
        new Paragraph({
          spacing: { after: 40 },
          children: [new TextRun({ text: entry.meta, color: MUTED, size: pt(9.5) })],
        }),
      );
    }
  }
  for (const line of entry.lines) {
    paragraphs.push(
      new Paragraph({
        bullet: { level: 0 },
        spacing: { after: 20 },
        children: [new TextRun({ text: line.text, size: pt(10) })],
      }),
    );
  }
  return paragraphs;
}

/** The CV of a version as a DOCX, with the identity's header. */
export async function renderCvDocx(content: CvContent, header: DocumentHeader): Promise<Buffer> {
  const modern = content.template === 'modern';
  const accent = modern ? ACCENT : INK;
  const headings = labelsOf(content.language).headings;
  const children: Paragraph[] = [];
  if (header.name) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: header.name, bold: true, size: pt(20), color: accent })],
      }),
    );
  }
  const contacts = [...header.contacts, ...(header.licences ? [header.licences] : [])];
  if (contacts.length > 0) {
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [new TextRun({ text: contacts.join(' · '), color: MUTED, size: pt(9.5) })],
      }),
    );
  }
  children.push(
    new Paragraph({
      spacing: { before: 120, after: 60 },
      children: [
        new TextRun({ text: content.title.text, bold: true, size: pt(12.5), color: accent }),
      ],
    }),
  );
  if (content.summary) {
    children.push(new Paragraph({ children: [new TextRun({ text: content.summary.text })] }));
  }
  for (const section of content.sections) {
    children.push(
      new Paragraph({
        spacing: { before: 280, after: 120 },
        border: {
          bottom: { style: BorderStyle.SINGLE, size: 6, color: modern ? ACCENT : LINE, space: 2 },
        },
        children: [
          new TextRun({
            text: headings[section.kind].toUpperCase(),
            bold: true,
            size: pt(10.5),
            color: accent,
          }),
        ],
      }),
      ...section.entries.flatMap((entry) => entryParagraphs(entry, section.kind)),
    );
  }
  const document = new Document({
    title: content.title.text,
    creator: 'Job4me',
    styles: {
      default: { document: { run: { font: 'Calibri', size: pt(10), color: INK } } },
    },
    sections: [
      {
        properties: {
          // A4, margins of about 17 mm (twips).
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 960, bottom: 960, left: 960, right: 960 },
          },
        },
        children,
      },
    ],
  });
  return Packer.toBuffer(document);
}

import type { CvContent, CvEntry, CvSection } from '@job4me/contracts';
import { labelsOf } from '@job4me/documents';
import {
  Document,
  Page,
  renderToBuffer,
  StyleSheet,
  Text,
  type TextProps,
  View,
} from '@react-pdf/renderer';
import { createElement as h, type ReactElement } from 'react';
import { LATIN, registerFonts, runs } from './fonts';
import type { DocumentHeader } from './header';

// The PDF of a CV (phase 4 plan, section 7; ADR 0020): one column, standard headings, selectable
// text, nothing but the content of the version and the header of the identity. No text smaller
// than 9 points, none in a colour close to the page: recruitment software reads all of it, and
// so does the reader.

export const INK = '#1a1a1a';
export const MUTED = '#4b5563';
const LINE = '#d1d5db';
/** The accent of the « Modern » template: the deep blue of Job4me. */
export const ACCENT = '#1e3a8a';

const styles = StyleSheet.create({
  page: {
    fontFamily: LATIN,
    fontSize: 10,
    lineHeight: 1.4,
    color: INK,
    paddingVertical: 40,
    paddingHorizontal: 48,
  },
  // A unitless lineHeight is resolved against the font size of the style that declares it, and
  // children inherit the result: the page's 1.4 gives 14 points, too short for the larger lines.
  name: { fontSize: 20, fontWeight: 700, lineHeight: 1.25 },
  contacts: { fontSize: 9.5, color: MUTED, marginTop: 2 },
  title: { fontSize: 12.5, fontWeight: 600, lineHeight: 1.3, marginTop: 10 },
  summary: { marginTop: 6 },
  section: { marginTop: 14 },
  heading: {
    fontSize: 10.5,
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    paddingBottom: 3,
    borderBottomWidth: 0.75,
    borderBottomColor: LINE,
    marginBottom: 6,
  },
  entry: { marginBottom: 6 },
  compactEntry: { marginBottom: 2 },
  entryHeading: { fontSize: 10.5, fontWeight: 600 },
  meta: { fontSize: 9.5, color: MUTED },
  bullet: { flexDirection: 'row', marginTop: 2 },
  bulletMark: { width: 10 },
  bulletText: { flex: 1 },
  inline: { flexDirection: 'row', flexWrap: 'wrap' },
});

/** The style of a span inside a line. */
interface SpanStyle {
  fontWeight?: number;
  color?: string;
}

/**
 * A text in its runs, each letter in a family that has it, all in the span's style. The spans
 * are spread as separate children of their line, so they need no key.
 */
export function spans(value: string, style: SpanStyle = {}): Array<string | ReactElement> {
  const plain = style.fontWeight === undefined && style.color === undefined;
  return runs(value).map((part) =>
    part.family === LATIN && plain
      ? part.text
      : h(
          Text,
          { style: { ...style, ...(part.family === LATIN ? {} : { fontFamily: part.family }) } },
          part.text,
        ),
  );
}

/** A line of text in its runs. */
export function text(value: string, style?: TextProps['style']): ReactElement {
  return h(Text, style ? { style } : {}, ...spans(value));
}

function entryOf(entry: CvEntry, section: CvSection['kind']): ReactElement {
  const compact = section !== 'experience' && section !== 'achievements';
  const headingText = entry.heading.text;
  const children: ReactElement[] = [];
  if (compact) {
    // Skills, languages, degrees: one line each, the name in bold, the level or school after it.
    children.push(
      h(
        Text,
        { key: 'line' },
        ...spans(headingText, { fontWeight: 600 }),
        ...(entry.meta ? spans(` · ${entry.meta}`, { color: MUTED }) : []),
      ),
    );
  } else {
    if (headingText) children.push(text(headingText, styles.entryHeading));
    if (entry.meta) children.push(text(entry.meta, styles.meta));
  }
  for (const line of entry.lines) {
    children.push(
      h(View, { key: line.key, style: styles.bullet, wrap: false }, [
        h(Text, { key: 'mark', style: styles.bulletMark }, '•'),
        h(View, { key: 'text', style: styles.bulletText }, text(line.text)),
      ]),
    );
  }
  return h(
    View,
    { key: entry.key, style: compact ? styles.compactEntry : styles.entry },
    ...children,
  );
}

function cvDocument(content: CvContent, header: DocumentHeader): ReactElement {
  const modern = content.template === 'modern';
  const accent = modern ? { color: ACCENT } : {};
  const headings = labelsOf(content.language).headings;
  const top: ReactElement[] = [];
  if (header.name) top.push(text(header.name, { ...styles.name, ...accent }));
  const contacts = [...header.contacts, ...(header.licences ? [header.licences] : [])];
  if (contacts.length > 0) top.push(text(contacts.join(' · '), styles.contacts));
  top.push(text(content.title.text, { ...styles.title, ...accent }));
  if (content.summary) top.push(text(content.summary.text, styles.summary));
  const sections = content.sections.map((section) =>
    h(
      View,
      { key: section.kind, style: styles.section },
      text(headings[section.kind], {
        ...styles.heading,
        ...(modern ? { color: ACCENT, borderBottomColor: ACCENT } : {}),
      }),
      ...section.entries.map((entry) => entryOf(entry, section.kind)),
    ),
  );
  return h(
    Document,
    {
      title: content.title.text,
      language: content.language,
      creator: 'Job4me',
      producer: 'Job4me',
    },
    h(Page, { size: 'A4', style: styles.page }, h(View, null, ...top), ...sections),
  );
}

/** The CV of a version as a PDF, with the identity's header. */
export async function renderCvPdf(content: CvContent, header: DocumentHeader): Promise<Buffer> {
  registerFonts();
  return renderToBuffer(cvDocument(content, header) as Parameters<typeof renderToBuffer>[0]);
}

/** The pages of a PDF we rendered: its page objects (react-pdf writes them uncompressed). */
export function countPages(bytes: Buffer): number {
  return (bytes.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
}

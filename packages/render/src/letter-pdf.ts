import type { LetterContent } from '@job4me/contracts';
import { Document, Page, renderToBuffer, StyleSheet, Text, View } from '@react-pdf/renderer';
import { createElement as h, type ReactElement } from 'react';
import { LATIN, registerFonts } from './fonts';
import type { DocumentHeader } from './header';
import { subjectLine } from './subject';
import { ACCENT, INK, MUTED, text } from './pdf';

// The PDF of a cover letter (phase 4 plan, section 7; ADR 0020), from one version's JSON: the
// sender's header and the signature from the identity, the recipient and the subject from the
// offer, the paragraphs as written. Nothing under 9 points, nothing in a colour close to the page.

const styles = StyleSheet.create({
  page: {
    fontFamily: LATIN,
    fontSize: 10.5,
    lineHeight: 1.45,
    color: INK,
    paddingVertical: 48,
    paddingHorizontal: 60,
  },
  name: { fontSize: 15, fontWeight: 700, lineHeight: 1.25 },
  contacts: { fontSize: 9.5, color: MUTED, marginTop: 2 },
  recipient: { fontWeight: 600, marginTop: 28 },
  date: { marginTop: 18, textAlign: 'right' },
  subject: { fontWeight: 700, marginTop: 14, marginBottom: 14 },
  paragraph: { marginBottom: 9 },
  line: { marginBottom: 2 },
  bullet: { flexDirection: 'row', marginTop: 2 },
  bulletMark: { width: 12 },
  bulletText: { flex: 1 },
  signature: { marginTop: 18, fontWeight: 600 },
});

/** How a paragraph reads: the proofs as a list, the profile line by line, the rest as prose. */
export function paragraphLayout(key: string): 'list' | 'lines' | 'prose' {
  if (key === 'proofs') return 'list';
  if (key === 'profile') return 'lines';
  return 'prose';
}

function paragraphOf(paragraph: LetterContent['paragraphs'][number]): ReactElement {
  const layout = paragraphLayout(paragraph.key);
  if (layout === 'prose') {
    return h(
      View,
      { key: paragraph.key, style: styles.paragraph },
      text(paragraph.lines.map((line) => line.text).join(' ')),
    );
  }
  return h(
    View,
    { key: paragraph.key, style: styles.paragraph },
    ...paragraph.lines.map((line) =>
      layout === 'list' && line.key.startsWith('fact:')
        ? h(View, { key: line.key, style: styles.bullet, wrap: false }, [
            h(Text, { key: 'mark', style: styles.bulletMark }, '•'),
            h(View, { key: 'text', style: styles.bulletText }, text(line.text)),
          ])
        : h(View, { key: line.key, style: styles.line }, text(line.text)),
    ),
  );
}

function letterDocument(
  content: LetterContent,
  header: DocumentHeader,
  dated: string,
): ReactElement {
  const accent = content.template === 'modern' ? { color: ACCENT } : {};
  const top: ReactElement[] = [];
  if (header.name) top.push(text(header.name, { ...styles.name, ...accent }));
  if (header.contacts.length > 0) top.push(text(header.contacts.join(' · '), styles.contacts));
  return h(
    Document,
    {
      title: content.subject.text,
      language: content.language,
      creator: 'Job4me',
      producer: 'Job4me',
    },
    h(
      Page,
      { size: 'A4', style: styles.page },
      h(View, null, ...top),
      ...(content.recipient ? [text(content.recipient.text, styles.recipient)] : []),
      text(dated, styles.date),
      text(subjectLine(content), { ...styles.subject, ...accent }),
      ...content.paragraphs.map(paragraphOf),
      ...(header.name ? [text(header.name, styles.signature)] : []),
    ),
  );
}

/** The letter of a version as a PDF, with the identity's header and signature. */
export async function renderLetterPdf(
  content: LetterContent,
  header: DocumentHeader,
  dated: string,
): Promise<Buffer> {
  registerFonts();
  return renderToBuffer(
    letterDocument(content, header, dated) as Parameters<typeof renderToBuffer>[0],
  );
}

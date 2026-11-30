import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { Font } from '@react-pdf/renderer';

// Inter in the PDF (phase 4 plan, decision D6; ADR 0020), from @fontsource/inter (OFL-1.1, its
// version pinned in the lockfile). Its files come by Unicode subsets: « latin » (French, Dutch,
// English, œ, €, typographic quotes) and « latin-ext » (ğ, ş, ł…). A text is cut into runs, each
// in the family that has its letters, so that no name of an employer loses a letter.

export const LATIN = 'Inter';
export const LATIN_EXT = 'InterExt';

/** The « latin » subset of Fontsource (its unicode-range). */
const LATIN_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0000, 0x00ff],
  [0x0131, 0x0131],
  [0x0152, 0x0153],
  [0x02bb, 0x02bc],
  [0x02c6, 0x02c6],
  [0x02da, 0x02da],
  [0x02dc, 0x02dc],
  [0x0304, 0x0304],
  [0x0308, 0x0308],
  [0x0329, 0x0329],
  [0x2000, 0x206f],
  [0x20ac, 0x20ac],
  [0x2122, 0x2122],
  [0x2191, 0x2191],
  [0x2193, 0x2193],
  [0x2212, 0x2212],
  [0x2215, 0x2215],
  [0xfeff, 0xfeff],
  [0xfffd, 0xfffd],
];

const inLatin = (code: number) => LATIN_RANGES.some(([low, high]) => code >= low && code <= high);

/** The text in runs, each with the family that draws its letters. */
export function runs(text: string): Array<{ text: string; family: string }> {
  const result: Array<{ text: string; family: string }> = [];
  for (const char of text) {
    const family = inLatin(char.codePointAt(0) ?? 0) ? LATIN : LATIN_EXT;
    const last = result.at(-1);
    if (last && last.family === family) last.text += char;
    else result.push({ text: char, family });
  }
  return result;
}

let registered = false;

/** Registers both families once, in the weights the templates use. */
export function registerFonts(): void {
  if (registered) return;
  const require = createRequire(import.meta.url);
  const files = join(dirname(require.resolve('@fontsource/inter/package.json')), 'files');
  for (const [family, subset] of [
    [LATIN, 'latin'],
    [LATIN_EXT, 'latin-ext'],
  ] as const) {
    Font.register({
      family,
      fonts: [
        { src: join(files, `inter-${subset}-400-normal.woff`), fontWeight: 400 },
        {
          src: join(files, `inter-${subset}-400-italic.woff`),
          fontWeight: 400,
          fontStyle: 'italic',
        },
        { src: join(files, `inter-${subset}-600-normal.woff`), fontWeight: 600 },
        { src: join(files, `inter-${subset}-700-normal.woff`), fontWeight: 700 },
      ],
    });
  }
  // A word is never cut: French and Dutch hyphenation differ from the English default.
  Font.registerHyphenationCallback((word) => [word]);
  registered = true;
}

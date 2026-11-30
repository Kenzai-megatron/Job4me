import { type CheerioAPI, load } from 'cheerio/slim';
import { cleanLine } from './text';

// Reading public pages (ADR 0013): cheerio parses the markup and never runs the page's code.
// Scripts, styles and templates go before anything is read, so that no CSS block or inline
// data ends up in a title (StepStone wraps every field in <style> blocks).

/** The page as a document to query; nothing of it is ever executed. */
export function parsePage(html: string): CheerioAPI {
  const $ = load(html);
  $('script, style, noscript, template, svg').remove();
  return $;
}

/** The text of the first element matched, on one line; empty when there is none. */
export function textOf(element: { first(): { text(): string } }): string {
  return cleanLine(element.first().text());
}

/**
 * The text of a data script the page carries, such as `<script id="__NEXT_DATA__">` (Next.js), to
 * read as data with a schema: the script is never run. Empty when there is none.
 */
export function scriptData(html: string, id: string): string {
  const $ = load(html);
  return $(`script[id="${id.replace(/[^A-Za-z0-9_-]/g, '')}"]`)
    .first()
    .text();
}

/**
 * A JavaScript string literal as a page writes it, `'…'` in `JSON.parse('…')`, decoded as data
 * and never evaluated: \xNN, \uNNNN and the one-letter escapes. Starts after the opening quote;
 * gives the text up to the closing quote, or null when the literal does not end or is malformed.
 */
export function jsStringAt(source: string, start: number, quote = "'"): string | null {
  const SIMPLE: Record<string, string> = {
    n: '\n',
    t: '\t',
    r: '\r',
    b: '\b',
    f: '\f',
    v: '\v',
    '0': '\0',
  };
  let out = '';
  for (let index = start; index < source.length; index += 1) {
    const char = source[index]!;
    if (char === quote) return out;
    if (char !== '\\') {
      out += char;
      continue;
    }
    const next = source[index + 1];
    if (next === undefined) return null;
    if (next === 'x' || next === 'u') {
      const size = next === 'x' ? 2 : 4;
      const hex = source.slice(index + 2, index + 2 + size);
      if (!new RegExp(`^[0-9a-fA-F]{${size}}$`).test(hex)) return null;
      out += String.fromCharCode(Number.parseInt(hex, 16));
      index += 1 + size;
      continue;
    }
    out += SIMPLE[next] ?? next;
    index += 1;
  }
  return null;
}

/** The text of an HTML fragment, on one line; nothing of it is ever executed. */
export function htmlText(html: string): string {
  const $ = parsePage(html);
  // Blocks keep a space between them once on one line.
  $('p, div, li, br, h1, h2, h3, h4, h5, h6, tr').after(' ');
  return cleanLine($.root().text());
}

/** An absolute http or https address from a link of the page, or null. */
export function absoluteLink(href: string | undefined, base: string): string | null {
  if (!href) return null;
  try {
    const url = new URL(href, base);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

/** "Office Assistant Office Assistant": some aggregators write a title twice. */
export function oneHalf(title: string): string {
  const words = title.split(' ');
  if (words.length % 2 !== 0) return title;
  const half = words.length / 2;
  const first = words.slice(0, half).join(' ');
  return first === words.slice(half).join(' ') ? first : title;
}

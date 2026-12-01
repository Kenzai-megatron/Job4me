import type { ConnectorContext } from '../connector';
import { CollectError } from '../errors';
import { fold } from '../text';

// The address of a keyword's search page on sites that serve one page per search term (the VDAB,
// Robert Half, Michael Page): « Contrôleur de gestion » becomes « controleur-de-gestion ».

/** Lower case words without accents, joined by hyphens; empty when nothing is left. */
export function keywordSlug(keyword: string): string {
  return fold(keyword)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** A keyword's page, or null when the site has none for it (404): nothing to read, no failure. */
export async function pageOrNothing(context: ConnectorContext, url: string) {
  try {
    return await context.http.getText(url);
  } catch (error) {
    if (error instanceof CollectError && error.code === 'http_error' && error.httpStatus === 404) {
      context.log.info('no search page for a keyword');
      return null;
    }
    throw error;
  }
}

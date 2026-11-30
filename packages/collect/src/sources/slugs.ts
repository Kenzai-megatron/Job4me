import { z } from 'zod';

// The job pages or categories of a site, set in the configuration as a comma-separated list
// ("controleur-de-gestion,comptable"): each one a path segment of lower case words.

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** The slugs of a list, empty ones aside. */
export function slugsOf(value: string): string[] {
  return value
    .split(',')
    .map((slug) => slug.trim())
    .filter((slug) => slug !== '');
}

/** A comma-separated list of slugs, each a path segment and nothing else. */
export const slugList = z
  .string()
  .max(500)
  .refine((value) => slugsOf(value).every((slug) => SLUG.test(slug)));

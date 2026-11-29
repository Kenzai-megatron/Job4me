import type { DocumentLanguage } from '@job4me/contracts';

// The language of an announcement (decision D3: the dossier is written in it): French, Dutch or
// English, by the small words each one uses most. Words shared by two of them (« de », « en »,
// « is ») count for neither. A tie, or a text too short to tell, means French.

const MARKERS: Record<DocumentLanguage, ReadonlySet<string>> = {
  fr: new Set(
    'le la les des une et pour avec vous nous dans est sur du au aux votre notre sont etre nos vos qui que poste profil entreprise mission experience equipe'.split(
      ' ',
    ),
  ),
  nl: new Set(
    'het een voor met van je jij wij ons onze zijn op bij als functie profiel bedrijf wat ben jouw ervaring ook naar werk wordt deze'.split(
      ' ',
    ),
  ),
  en: new Set(
    'the and for with you we our your are of to on role company team will an this as experience skills work'.split(
      ' ',
    ),
  ),
};

/** The language an announcement is written in. */
export function detectLanguage(text: string): DocumentLanguage {
  const words = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}]+/u);
  const counts: Record<DocumentLanguage, number> = { fr: 0, nl: 0, en: 0 };
  for (const word of words) {
    for (const language of ['fr', 'nl', 'en'] as const) {
      if (MARKERS[language].has(word)) counts[language] += 1;
    }
  }
  const best = (['nl', 'en'] as const).reduce<DocumentLanguage>(
    (winner, language) => (counts[language] > counts[winner] ? language : winner),
    'fr',
  );
  return counts[best] >= 3 ? best : 'fr';
}

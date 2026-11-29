import type { DocumentLanguage, MasterCvLayout } from '@job4me/contracts';
import { cvElements, type CvProfile } from './master-cv';

// The CV adapted to an offer without AI (phase 4 plan, section 5): nothing is rewritten. The
// achievements and the skills that the announcement asks for move up, within their experience or
// their section; experiences keep their order, the most recent first, so the CV still reads in
// time. What Mehdi hid on the master CV stays hidden.

/** Words of four letters or more that say nothing of a job: French, Dutch, English, ad jargon. */
const STOPWORDS = new Set(
  [
    // French
    'avec dans pour vous nous votre notre leur leurs plus sont etre avoir fait faire chaque comme',
    'mais aussi tres tout tous toute toutes cette entre sans sous vers chez dont elle elles cela',
    'ceci celui celle ainsi alors apres avant depuis encore quand quel quelle quels quelles selon',
    'leurs autre autres meme memes bien faut peut doit sera seront etes avez sommes nouvelle',
    'nouveau poste postes profil mission missions candidat candidate candidats entreprise societe',
    'offre offres emploi temps plein partiel contrat semaine semaines jours mois annee annees',
    'travail travailler equipe sein afin niveau minimum souhaite souhaitee souhaitable requis',
    'requise exige exigee atout votre vos lieu salaire avantages description fonction fonctions',
    // Dutch
    'voor zijn deze niet naar zich ook meer werk word worden heeft hebben onze jouw jij wij',
    'zoals bent kunnen moet moeten binnen tijdens zeer goed goede functie vacature profiel',
    'kandidaat bedrijf team week jaar jaren uren contract',
    // English
    'this that with from your will have they them their there about into which what when where',
    'while would could should also very more most such than then only other some each both',
    'role position candidate company team work working week weeks year years full part time',
    'contract salary benefits location description requirements required preferred',
  ]
    .join(' ')
    .split(' '),
);
const MIN_LENGTH = 4;

/** Lower case, without accents; other characters a single space; padded with spaces. */
export function normalize(text: string): string {
  const plain = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim();
  return ` ${plain} `;
}

/** A crude stem: the plural of French and English words (« tableaux », « controles »). */
const stem = (word: string) => (word.length >= 5 ? word.replace(/[sx]$/u, '') : word);

/** The meaningful words of a text, stemmed. */
function termsOf(text: string): Set<string> {
  return new Set(
    normalize(text)
      .trim()
      .split(' ')
      .filter((word) => word.length >= MIN_LENGTH && !STOPWORDS.has(word))
      .map(stem),
  );
}

/** Whether a normalized text holds the phrase as whole words (« sql », « power bi »). */
function holds(normalized: string, phrase: string): boolean {
  const needle = normalize(phrase);
  return needle.trim().length > 0 && normalized.includes(needle);
}

export interface AdaptedCv {
  /** The master CV's layout with the relevant elements first in their group. */
  layout: MasterCvLayout;
  /** The visible achievements that answer the offer, the closest first. */
  facts: string[];
  /** The visible skills the offer names, in the CV's order. */
  skills: string[];
}

/** The layout of the CV adapted to an announcement, and what answers it. */
export function adaptLayout(
  profile: CvProfile,
  layout: MasterCvLayout,
  offerText: string,
  language: DocumentLanguage = 'fr',
): AdaptedCv {
  const offer = normalize(offerText);
  const offerTerms = termsOf(offerText);
  const facts = new Map(profile.facts.map((fact) => [fact.id, fact.text]));
  const skills = new Map(profile.skills.map((skill) => [skill.id, skill.name]));
  // A skill of the profile that the offer names: short (« SQL ») but it says much.
  const named = profile.skills.map((skill) => skill.name).filter((name) => holds(offer, name));

  const scoreOf = (key: string): number => {
    const [kind, id = ''] = key.split(':');
    if (kind === 'skill') return holds(offer, skills.get(id) ?? '') ? 1 : 0;
    if (kind !== 'fact') return 0;
    const text = facts.get(id) ?? '';
    const normalized = normalize(text);
    let score = 0;
    for (const term of termsOf(text)) if (offerTerms.has(term)) score += 1;
    for (const name of named) if (holds(normalized, name)) score += 2;
    return score;
  };

  const elements = cvElements(profile, layout, language).map((element) => ({
    ...element,
    score: scoreOf(element.key),
  }));
  // Only achievements and skills move, within their group (an experience's achievements, the
  // other achievements, the skills), into the places they held: a description stays first in
  // its experience, everything else where it was. A stable sort keeps ties in the CV's order.
  const movable = (key: string) => key.startsWith('fact:') || key.startsWith('skill:');
  const groups = new Map<string, number[]>();
  elements.forEach((element, index) => {
    if (!movable(element.key)) return;
    const group = `${element.section}|${element.parent ?? ''}`;
    groups.set(group, [...(groups.get(group) ?? []), index]);
  });
  const ordered = [...elements];
  for (const slots of groups.values()) {
    const sorted = slots.map((slot) => elements[slot]!).sort((a, b) => b.score - a.score);
    slots.forEach((slot, rank) => {
      ordered[slot] = sorted[rank]!;
    });
  }
  const visible = elements.filter((element) => !element.hidden && element.score > 0);
  return {
    layout: { ...layout, order: ordered.map((element) => element.key) },
    facts: visible
      .filter((element) => element.key.startsWith('fact:'))
      .sort((a, b) => b.score - a.score)
      .map((element) => element.key.slice('fact:'.length)),
    skills: visible
      .filter((element) => element.key.startsWith('skill:'))
      .map((element) => element.key.slice('skill:'.length)),
  };
}

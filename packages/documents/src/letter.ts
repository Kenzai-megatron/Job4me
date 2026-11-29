import type {
  CvContent,
  CvEntry,
  CvSectionKind,
  DocumentLine,
  LetterContent,
  LineSource,
  MailContent,
} from '@job4me/contracts';
import { byRecency, type CvProfile } from './master-cv';
import type { AdaptedCv } from './relevance';

// The letter and the mail of a dossier without AI (phase 4 plan, section 5; decision D1): a
// template filled with the facts of the profile, each quoted as it stands, with its source. The
// formulas around them state nothing about Mehdi and are written without gender. In French: the
// facts are, and only Claude translates them (decision D3). The identity never enters here: the
// name and contact details are added at export, or by the screen when the mail is copied.

/** What the template needs of the offer: its title and its employer. */
export interface DossierOffer {
  title: string;
  company: string | null;
}

/** What the template needs of the profile document besides the CV. */
export interface DossierPractical {
  motivations: string | null;
  /** YYYY-MM-DD. */
  availableFrom: string | null;
}

export interface DossierInput {
  profile: CvProfile;
  practical: DossierPractical;
  offer: DossierOffer;
  /** The adapted CV: its skills, languages and degrees, in the order of the offer. */
  cv: CvContent;
  adapted: AdaptedCv;
  /** YYYY-MM-DD in Brussels: an availability date already past means « immediately ». */
  today: string;
}

const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

/** « mars 2022 » from 2022-03. */
export const monthYear = (value: string) =>
  `${MONTHS[Number(value.slice(5, 7)) - 1] ?? ''} ${value.slice(0, 4)}`;

/** « 1er mars 2027 », « 15 mars 2027 » from 2027-03-15. */
export function longDate(value: string): string {
  const day = Number(value.slice(8, 10));
  return `${day === 1 ? '1er' : String(day)} ${monthYear(value)}`;
}

/** « de » or « d’ » before a word: « le poste d’analyste », « le poste de comptable ». */
const de = (word: string) => (/^[aeiouyhàâäéèêëîïôöùûü]/iu.test(word) ? 'd’' : 'de ');

const OFFER: LineSource = { kind: 'offer', id: null };

function templateLine(key: string, text: string, sources: LineSource[] = []): DocumentLine {
  return { key, text, sources: sources.slice(0, 12), origin: 'template', check: null };
}

/** A fact quoted as it stands. */
function factLine(fact: { id: string; text: string; experienceId: string | null }): DocumentLine {
  return {
    key: `fact:${fact.id}`,
    text: fact.text,
    sources: [
      { kind: 'fact', id: fact.id },
      ...(fact.experienceId ? [{ kind: 'experience' as const, id: fact.experienceId }] : []),
    ],
    origin: 'profile',
    check: null,
  };
}

/** The first sentences of a text, up to about `limit` characters, ending with a full stop. */
function opening(text: string, limit: number): string {
  const sentences = text
    .replace(/\s+/gu, ' ')
    .trim()
    .split(/(?<=[.!?…])\s/u);
  let result = '';
  for (const sentence of sentences) {
    if (result && result.length + sentence.length + 1 > limit) break;
    result = result ? `${result} ${sentence}` : sentence;
  }
  if (result.length > limit) {
    const cut = result.lastIndexOf(' ', limit);
    result = `${result.slice(0, cut > 0 ? cut : limit)}…`;
  }
  return /[.!?…]$/u.test(result) ? result : `${result}.`;
}

/** The current position, or else the latest one, of what the CV shows. */
function positionLine(input: DossierInput): DocumentLine | null {
  const hidden = new Set(input.adapted.layout.hidden);
  const [latest] = [...input.profile.experiences]
    .filter((experience) => !hidden.has(`experience:${experience.id}`))
    .sort(byRecency);
  if (!latest) return null;
  const source: LineSource[] = [{ kind: 'experience', id: latest.id }];
  if (latest.current) {
    const since = latest.startMonth ? `, depuis ${monthYear(latest.startMonth)}` : '';
    return templateLine(
      'position',
      `J’occupe actuellement le poste ${de(latest.title)}${latest.title} chez ${latest.employer}${since}.`,
      source,
    );
  }
  const period = latest.startMonth
    ? ` (${monthYear(latest.startMonth)} – ${monthYear(latest.endMonth ?? latest.startMonth)})`
    : '';
  return templateLine(
    'position',
    `Mon dernier poste : ${latest.title} chez ${latest.employer}${period}.`,
    source,
  );
}

/** The achievements to put forward: those that answer the offer, then the CV's first ones. */
function proofs(input: DossierInput, count: number) {
  const facts = new Map(input.profile.facts.map((fact) => [fact.id, fact]));
  const inCv = input.cv.sections
    .filter((section) => section.kind === 'experience' || section.kind === 'achievements')
    .flatMap((section) => section.entries.flatMap((entry) => entry.lines))
    .filter((line) => line.key.startsWith('fact:'))
    .map((line) => line.key.slice('fact:'.length));
  const ids = [...new Set([...input.adapted.facts, ...inCv])].slice(0, count);
  return ids.flatMap((id) => {
    const fact = facts.get(id);
    return fact ? [fact] : [];
  });
}

const entriesOf = (cv: CvContent, kind: CvSectionKind) =>
  cv.sections.find((section) => section.kind === kind)?.entries ?? [];

const sourcesOf = (entries: readonly CvEntry[]) =>
  entries.flatMap((entry) => entry.heading.sources);

/** What the profile holds besides the achievements: skills, languages, the latest degree. */
function profileLines(cv: CvContent): DocumentLine[] {
  const lines: DocumentLine[] = [];
  const skills = entriesOf(cv, 'skills').slice(0, 5);
  if (skills.length > 0) {
    const list = skills
      .map((entry) => (entry.meta ? `${entry.heading.text} (${entry.meta})` : entry.heading.text))
      .join(', ');
    lines.push(templateLine('skills', `Mes compétences : ${list}.`, sourcesOf(skills)));
  }
  const languages = entriesOf(cv, 'languages').slice(0, 6);
  if (languages.length > 0) {
    const list = languages
      .map((entry) => {
        const name = entry.heading.text;
        const lower = name.charAt(0).toLocaleLowerCase('fr') + name.slice(1);
        return entry.meta ? `${lower} (${entry.meta})` : lower;
      })
      .join(', ');
    lines.push(templateLine('languages', `Langues : ${list}.`, sourcesOf(languages)));
  }
  const [degree] = entriesOf(cv, 'education');
  if (degree) {
    const where = degree.meta ? ` (${degree.meta.replaceAll(' · ', ', ')})` : '';
    lines.push(
      templateLine('education', `Formation : ${degree.heading.text}${where}.`, sourcesOf([degree])),
    );
  }
  return lines;
}

/** The cover letter of a dossier, from the template. */
export function buildLetter(input: DossierInput): LetterContent {
  const { offer, practical } = input;
  const company = offer.company?.trim() || null;
  const position = positionLine(input);
  const facts = proofs(input, 3);
  const profile = profileLines(input.cv);
  const motivations = practical.motivations?.trim();
  const paragraphs: LetterContent['paragraphs'] = [
    { key: 'greeting', lines: [templateLine('greeting', 'Madame, Monsieur,')] },
    {
      key: 'opening',
      lines: [
        templateLine(
          'opening',
          `Votre offre « ${offer.title} »${company ? ` (${company})` : ''} a retenu mon attention.`,
          [OFFER],
        ),
        ...(position ? [position] : []),
      ],
    },
    ...(facts.length > 0
      ? [
          {
            key: 'proofs',
            lines: [
              templateLine('proofs', 'Quelques réalisations en lien avec ce poste :'),
              ...facts.map(factLine),
            ],
          },
        ]
      : []),
    ...(profile.length > 0 ? [{ key: 'profile', lines: profile }] : []),
    ...(motivations
      ? [
          {
            key: 'motivation',
            lines: [
              templateLine('motivation', `Ce que je recherche : ${opening(motivations, 400)}`, [
                { kind: 'motivations', id: null },
              ]),
            ],
          },
        ]
      : []),
    {
      key: 'closing',
      lines: [
        ...(practical.availableFrom
          ? [
              templateLine(
                'availability',
                practical.availableFrom <= input.today
                  ? 'Je suis disponible immédiatement.'
                  : `Je suis disponible à partir du ${longDate(practical.availableFrom)}.`,
                [{ kind: 'practical', id: null }],
              ),
            ]
          : []),
        templateLine(
          'closing',
          'Je vous remercie pour l’attention portée à ma candidature et reste à votre disposition pour un entretien.',
        ),
      ],
    },
    {
      key: 'signoff',
      lines: [
        templateLine(
          'signoff',
          'Veuillez agréer, Madame, Monsieur, l’expression de mes salutations distinguées.',
        ),
      ],
    },
  ];
  return {
    kind: 'letter',
    language: 'fr',
    template: input.cv.template,
    recipient: company ? templateLine('recipient', company, [OFFER]) : null,
    subject: templateLine('subject', `Candidature au poste « ${offer.title} »`, [OFFER]),
    paragraphs,
  };
}

/** The mail to the recruiter, from the template: short, the CV and the letter attached. */
export function buildMail(input: DossierInput): MailContent {
  const company = input.offer.company?.trim() || null;
  const position = positionLine(input);
  const [fact] = proofs(input, 1);
  return {
    kind: 'mail',
    language: 'fr',
    subject: templateLine('subject', `Candidature : ${input.offer.title}`, [OFFER]),
    lines: [
      templateLine('greeting', 'Madame, Monsieur,'),
      templateLine(
        'application',
        `Je vous adresse ma candidature au poste « ${input.offer.title} »${company ? ` proposé par ${company}` : ''}.`,
        [OFFER],
      ),
      ...(position ? [position] : []),
      ...(fact
        ? [
            {
              ...factLine(fact),
              text: `Par exemple : ${fact.text}`,
              origin: 'template' as const,
            },
          ]
        : []),
      templateLine(
        'attachments',
        'Vous trouverez en pièces jointes mon CV et ma lettre de motivation.',
      ),
      templateLine('closing', 'Je reste à votre disposition pour un entretien.'),
      templateLine('signoff', 'Bien cordialement,'),
    ],
  };
}

import type { CvSectionKind, DocumentLanguage } from '@job4me/contracts';

// The words a document writes around the facts of the profile, in the document's language: level
// names, language names, « today ». Never a fact: they only say how a fact is measured.

interface Labels {
  skillLevels: Record<string, string>;
  languages: Record<string, string>;
  today: string;
  years: (count: number) => string;
  /** The standard headings of a CV's sections, as recruitment software expects them. */
  headings: Record<CvSectionKind, string>;
  /** « Permis B » from the categories of the identity. */
  licences: (categories: readonly string[]) => string;
  /**
   * The formulas of a letter and a mail (ADR 0021): written by the template, never by the AI,
   * without gender; they state nothing about the candidate.
   */
  formulas: {
    greeting: string;
    thanks: string;
    signoff: string;
    attachments: string;
    mailClosing: string;
    mailSignoff: string;
    letterSubject: (title: string) => string;
    mailSubject: (title: string) => string;
    /** The follow-up (ADR 0025): one sentence on the application sent, never a new fact. */
    followUp: (title: string, date: string) => string;
    /** « Objet » before the subject of a letter. */
    subjectLabel: string;
    /** The locale the date of a letter is written in. */
    locale: string;
    /** « Bruxelles, le 29 novembre 2026 ». */
    dateLine: (place: string | null, date: string) => string;
  };
}

const FR: Labels = {
  skillLevels: {
    beginner: 'débutant',
    intermediate: 'intermédiaire',
    advanced: 'avancé',
    expert: 'expert',
  },
  languages: {
    fr: 'Français',
    nl: 'Néerlandais',
    en: 'Anglais',
    de: 'Allemand',
    es: 'Espagnol',
    it: 'Italien',
    pt: 'Portugais',
    ar: 'Arabe',
    tr: 'Turc',
    pl: 'Polonais',
    ru: 'Russe',
  },
  today: 'aujourd’hui',
  years: (count) => `${String(count).replace('.', ',')} ${count < 2 ? 'an' : 'ans'}`,
  headings: {
    experience: 'Expérience',
    achievements: 'Réalisations',
    skills: 'Compétences',
    languages: 'Langues',
    education: 'Formation',
    certifications: 'Certifications',
  },
  licences: (categories) => `Permis ${categories.join(', ')}`,
  formulas: {
    greeting: 'Madame, Monsieur,',
    thanks:
      'Je vous remercie pour l’attention portée à ma candidature et reste à votre disposition pour un entretien.',
    signoff: 'Veuillez agréer, Madame, Monsieur, l’expression de mes salutations distinguées.',
    attachments: 'Vous trouverez en pièces jointes mon CV et ma lettre de motivation.',
    mailClosing: 'Je reste à votre disposition pour un entretien.',
    mailSignoff: 'Bien cordialement,',
    letterSubject: (title) => `Candidature au poste « ${title} »`,
    mailSubject: (title) => `Candidature : ${title}`,
    followUp: (title, date) =>
      `Je me permets de revenir vers vous au sujet de ma candidature au poste « ${title} », envoyée le ${date}. Elle reste d’actualité.`,
    subjectLabel: 'Objet',
    locale: 'fr-BE',
    dateLine: (place, date) => {
      const day = date.replace(/^1 /u, '1er ');
      return place ? `${place}, le ${day}` : `Le ${day}`;
    },
  },
};

const NL: Labels = {
  skillLevels: {
    beginner: 'beginner',
    intermediate: 'gevorderd',
    advanced: 'ervaren',
    expert: 'expert',
  },
  languages: {
    fr: 'Frans',
    nl: 'Nederlands',
    en: 'Engels',
    de: 'Duits',
    es: 'Spaans',
    it: 'Italiaans',
    pt: 'Portugees',
    ar: 'Arabisch',
    tr: 'Turks',
    pl: 'Pools',
    ru: 'Russisch',
  },
  today: 'heden',
  years: (count) => `${String(count).replace('.', ',')} jaar`,
  headings: {
    experience: 'Werkervaring',
    achievements: 'Realisaties',
    skills: 'Vaardigheden',
    languages: 'Talen',
    education: 'Opleiding',
    certifications: 'Certificaten',
  },
  licences: (categories) => `Rijbewijs ${categories.join(', ')}`,
  formulas: {
    greeting: 'Geachte heer, mevrouw,',
    thanks:
      'Ik dank u voor de aandacht die u aan mijn sollicitatie besteedt en licht ze graag toe in een gesprek.',
    signoff: 'Met vriendelijke groeten,',
    attachments: 'In bijlage vindt u mijn cv en mijn motivatiebrief.',
    mailClosing: 'Ik sta tot uw beschikking voor een gesprek.',
    mailSignoff: 'Met vriendelijke groeten,',
    letterSubject: (title) => `Sollicitatie voor de functie ‘${title}’`,
    mailSubject: (title) => `Sollicitatie: ${title}`,
    followUp: (title, date) =>
      `Graag kom ik terug op mijn sollicitatie voor de functie « ${title} », verstuurd op ${date}. Ik blijf zeer geïnteresseerd.`,
    subjectLabel: 'Betreft',
    locale: 'nl-BE',
    dateLine: (place, date) => (place ? `${place}, ${date}` : date),
  },
};

const EN: Labels = {
  skillLevels: {
    beginner: 'beginner',
    intermediate: 'intermediate',
    advanced: 'advanced',
    expert: 'expert',
  },
  languages: {
    fr: 'French',
    nl: 'Dutch',
    en: 'English',
    de: 'German',
    es: 'Spanish',
    it: 'Italian',
    pt: 'Portuguese',
    ar: 'Arabic',
    tr: 'Turkish',
    pl: 'Polish',
    ru: 'Russian',
  },
  today: 'present',
  years: (count) => `${count} ${count === 1 ? 'year' : 'years'}`,
  headings: {
    experience: 'Experience',
    achievements: 'Achievements',
    skills: 'Skills',
    languages: 'Languages',
    education: 'Education',
    certifications: 'Certifications',
  },
  licences: (categories) => `Driving licence ${categories.join(', ')}`,
  formulas: {
    greeting: 'Dear Sir or Madam,',
    thanks:
      'Thank you for considering my application; I would welcome the opportunity to discuss it with you.',
    signoff: 'Yours faithfully,',
    attachments: 'Please find attached my CV and cover letter.',
    mailClosing: 'I would be glad to discuss my application with you.',
    mailSignoff: 'Kind regards,',
    letterSubject: (title) => `Application for the position of “${title}”`,
    mailSubject: (title) => `Application: ${title}`,
    followUp: (title, date) =>
      `I am following up on my application for the « ${title} » position, sent on ${date}. I remain very interested.`,
    subjectLabel: 'Subject',
    locale: 'en-GB',
    dateLine: (place, date) => (place ? `${place}, ${date}` : date),
  },
};

export function labelsOf(language: DocumentLanguage): Labels {
  return language === 'nl' ? NL : language === 'en' ? EN : FR;
}

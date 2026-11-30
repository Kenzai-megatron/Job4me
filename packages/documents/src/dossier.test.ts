import { letterContentSchema, mailContentSchema } from '@job4me/contracts';
import { describe, expect, it } from 'vitest';
import { buildLetter, buildMail, type DossierInput } from './letter';
import { buildMasterCv, type CvProfile, EMPTY_LAYOUT } from './master-cv';
import { buildFollowUp } from './follow-up';
import { adaptLayout } from './relevance';

// The dossier of an offer without AI (phase 4 plan, section 5), on a fictitious profile: the CV
// adapted by order only, the letter and the mail from templates, each fact quoted with its source.

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;

const profile: CvProfile = {
  targetJob: { id: id(1), title: 'Comptable' },
  experiences: [
    {
      id: id(10),
      title: 'Aide-comptable',
      employer: 'Démo Fiduciaire',
      location: 'Bruxelles',
      startMonth: '2019-01',
      endMonth: '2021-06',
      current: false,
      description: null,
    },
    {
      id: id(11),
      title: 'Comptable',
      employer: 'Exemple SA',
      location: null,
      startMonth: '2021-09',
      endMonth: null,
      current: true,
      description: 'Comptabilité générale d’une PME de 40 personnes.',
    },
  ],
  facts: [
    { id: id(20), text: 'Clôtures mensuelles en 5 jours au lieu de 8.', experienceId: id(11) },
    { id: id(21), text: 'Migration de la comptabilité vers Winbooks.', experienceId: id(11) },
    { id: id(22), text: 'Encodage de 3 000 factures par an.', experienceId: id(10) },
    { id: id(23), text: 'Bénévole trésorier d’un club sportif.', experienceId: null },
  ],
  skills: [
    { id: id(30), name: 'Excel', level: 'advanced', years: 6 },
    { id: id(31), name: 'Winbooks', level: 'expert', years: 4 },
    { id: id(32), name: 'SAP', level: null, years: null },
  ],
  languages: [
    { id: id(40), language: 'nl', overall: 'B1' },
    { id: id(41), language: 'fr', overall: 'C2' },
  ],
  educations: [
    { id: id(50), degree: 'Bachelier en comptabilité', institution: 'HE Démo', year: 2018 },
  ],
  certifications: [],
};

const OFFER_TEXT =
  'Comptable (H/F/X). Vous accompagnez la migration vers un nouveau logiciel et l’encodage sous SAP.';

const linesOf = (cv: ReturnType<typeof buildMasterCv>, kind: string) =>
  cv.sections.find((section) => section.kind === kind)?.entries ?? [];

function input(overrides: Partial<DossierInput> = {}, layout = EMPTY_LAYOUT): DossierInput {
  const adapted = adaptLayout(profile, layout, OFFER_TEXT);
  return {
    profile,
    practical: { motivations: null, availableFrom: null },
    offer: { title: 'Comptable (H/F/X)', company: 'Exemple Retail' },
    cv: buildMasterCv(profile, adapted.layout, { language: 'fr', template: 'modern' }),
    adapted,
    today: '2026-11-29',
    ...overrides,
  };
}

describe('the CV adapted to an offer', () => {
  it('moves up the achievements and skills the offer asks for, rewriting nothing', () => {
    const adapted = adaptLayout(profile, EMPTY_LAYOUT, OFFER_TEXT);
    const cv = buildMasterCv(profile, adapted.layout, { language: 'fr', template: 'classic' });
    const [current, previous] = linesOf(cv, 'experience');
    // Experiences keep their order, the current one first; its description stays first.
    expect(current?.heading.text).toBe('Comptable — Exemple SA');
    expect(previous?.heading.text).toBe('Aide-comptable — Démo Fiduciaire');
    expect(current?.lines.map((line) => line.text)).toEqual([
      'Comptabilité générale d’une PME de 40 personnes.',
      'Migration de la comptabilité vers Winbooks.',
      'Clôtures mensuelles en 5 jours au lieu de 8.',
    ]);
    // The offer names SAP: it goes first among the skills.
    expect(linesOf(cv, 'skills').map((entry) => entry.heading.text)).toEqual([
      'SAP',
      'Winbooks',
      'Excel',
    ]);
    expect(adapted.facts).toEqual(expect.arrayContaining([id(21), id(22)]));
    expect(adapted.facts).not.toContain(id(20));
    expect(adapted.skills).toEqual([id(32)]);
    // The same lines as the master CV, only in another order.
    const master = buildMasterCv(profile, EMPTY_LAYOUT, { language: 'fr', template: 'classic' });
    const texts = (content: typeof cv) =>
      content.sections.flatMap((section) =>
        section.entries.flatMap((entry) => [entry.heading.text, ...entry.lines.map((l) => l.text)]),
      );
    expect(texts(cv).sort()).toEqual(texts(master).sort());
  });

  it('keeps hidden what the master CV hides, and leaves it out of what answers the offer', () => {
    const layout = { ...EMPTY_LAYOUT, hidden: [`fact:${id(21)}`] };
    const adapted = adaptLayout(profile, layout, OFFER_TEXT);
    const cv = buildMasterCv(profile, adapted.layout, { language: 'fr', template: 'classic' });
    expect(JSON.stringify(cv)).not.toContain('Winbooks.');
    expect(adapted.facts).toEqual([id(22)]);
  });
});

describe('the letter from the template', () => {
  it('quotes the facts as they stand, each with its source, around formulas without gender', () => {
    const letter = buildLetter(input());
    expect(letterContentSchema.parse(letter)).toEqual(letter);
    expect(letter.template).toBe('modern');
    expect(letter.recipient).toMatchObject({
      text: 'Exemple Retail',
      sources: [{ kind: 'offer' }],
    });
    expect(letter.subject.text).toBe('Candidature au poste « Comptable (H/F/X) »');
    const lines = letter.paragraphs.flatMap((paragraph) => paragraph.lines);
    expect(lines.map((line) => line.text)).toEqual([
      'Madame, Monsieur,',
      'Votre offre « Comptable (H/F/X) » (Exemple Retail) a retenu mon attention.',
      'J’occupe actuellement le poste de Comptable chez Exemple SA, depuis septembre 2021.',
      'Quelques réalisations en lien avec ce poste :',
      'Migration de la comptabilité vers Winbooks.',
      'Encodage de 3 000 factures par an.',
      'Clôtures mensuelles en 5 jours au lieu de 8.',
      'Mes compétences : SAP, Winbooks (expert, 4 ans), Excel (avancé, 6 ans).',
      'Langues : français (C2), néerlandais (B1).',
      'Formation : Bachelier en comptabilité (HE Démo, 2018).',
      'Je vous remercie pour l’attention portée à ma candidature et reste à votre disposition pour un entretien.',
      'Veuillez agréer, Madame, Monsieur, l’expression de mes salutations distinguées.',
    ]);
    // Only the formulas go without a source: they state nothing about the candidate.
    const unsourced = lines.filter((line) => line.sources.length === 0).map((line) => line.key);
    expect(unsourced).toEqual(['greeting', 'proofs', 'closing', 'signoff']);
    const proof = lines.find((line) => line.key === `fact:${id(21)}`);
    expect(proof).toMatchObject({
      origin: 'profile',
      sources: [
        { kind: 'fact', id: id(21) },
        { kind: 'experience', id: id(11) },
      ],
    });
  });

  it('writes the availability, an opening of the motivations, and « d’ » before a vowel', () => {
    const analyst: CvProfile = {
      ...profile,
      experiences: profile.experiences.map((experience) =>
        experience.current ? { ...experience, title: 'Analyste financier' } : experience,
      ),
    };
    const long = `${'Rejoindre une équipe qui mesure ce qu’elle fait. '.repeat(12)}Fin.`;
    const later = buildLetter(
      input({
        profile: analyst,
        practical: { motivations: long, availableFrom: '2027-03-01' },
      }),
    );
    const texts = later.paragraphs.flatMap((paragraph) => paragraph.lines.map((line) => line.text));
    expect(texts).toContain(
      'J’occupe actuellement le poste d’Analyste financier chez Exemple SA, depuis septembre 2021.',
    );
    expect(texts).toContain('Je suis disponible à partir du 1er mars 2027.');
    const motivation = texts.find((text) => text.startsWith('Ce que je recherche : '));
    expect(motivation!.length).toBeLessThanOrEqual('Ce que je recherche : '.length + 401);
    expect(motivation).toMatch(/\.$/u);
    const now = buildLetter(
      input({ practical: { motivations: null, availableFrom: '2026-01-15' } }),
    );
    expect(JSON.stringify(now)).toContain('Je suis disponible immédiatement.');
  });

  it('never holds a contact detail: the identity is added at export', () => {
    const letter = buildLetter(input());
    expect(JSON.stringify(letter)).not.toMatch(/@|\+32/u);
  });
});

describe('the mail from the template', () => {
  it('names the offer and its employer, one achievement, and the attachments', () => {
    const mail = buildMail(input());
    expect(mailContentSchema.parse(mail)).toEqual(mail);
    expect(mail.subject.text).toBe('Candidature : Comptable (H/F/X)');
    expect(mail.lines.map((line) => line.text)).toEqual([
      'Madame, Monsieur,',
      'Je vous adresse ma candidature au poste « Comptable (H/F/X) » proposé par Exemple Retail.',
      'J’occupe actuellement le poste de Comptable chez Exemple SA, depuis septembre 2021.',
      'Par exemple : Migration de la comptabilité vers Winbooks.',
      'Vous trouverez en pièces jointes mon CV et ma lettre de motivation.',
      'Je reste à votre disposition pour un entretien.',
      'Bien cordialement,',
    ]);
    const without = buildMail(input({ offer: { title: 'Comptable', company: null } }));
    expect(without.lines[1]?.text).toBe('Je vous adresse ma candidature au poste « Comptable ».');
  });
});

describe('the follow-up', () => {
  it('writes a short mail in the language of the application, from facts only', () => {
    const sentAt = new Date('2026-11-30T09:00:00Z');
    const fr = buildFollowUp({
      language: 'fr',
      title: 'Comptable (H/F/X)',
      subject: 'Candidature : Comptable (H/F/X)',
      sentAt,
      name: 'Alex Exemple',
    });
    expect(fr.subject).toBe('Re: Candidature : Comptable (H/F/X)');
    expect(fr.text).toBe(
      [
        'Madame, Monsieur,',
        '',
        'Je me permets de revenir vers vous au sujet de ma candidature au poste « Comptable (H/F/X) », envoyée le 30 novembre 2026. Elle reste d’actualité.',
        'Je reste à votre disposition pour un entretien.',
        '',
        'Bien cordialement,',
        'Alex Exemple',
      ].join('\n'),
    );
    const nl = buildFollowUp({
      language: 'nl',
      title: 'Boekhouder',
      subject: 'Re: Sollicitatie: Boekhouder',
      sentAt,
      name: null,
    });
    expect(nl.subject).toBe('Re: Sollicitatie: Boekhouder');
    expect(nl.text).toContain('verstuurd op 30 november 2026');
    expect(nl.text.endsWith('Met vriendelijke groeten,')).toBe(true);
  });
});

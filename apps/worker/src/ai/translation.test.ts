import type { CvContent } from '@job4me/contracts';
import { describe, expect, it } from 'vitest';
import {
  checkTranslation,
  translatedCv,
  translationAnswerSchema,
  translationItems,
  translationUserMessage,
} from './translation';

// The CV of a dossier translated by Claude (decision D3) and its checks (ADR 0021), on a
// fictitious CV: what is sent, how each translation is judged, where it goes back.

const line = (key: string, text: string) => ({
  key,
  text,
  sources: [{ kind: 'fact' as const, id: '00000000-0000-7000-8000-000000000020' }],
  origin: 'profile' as const,
  check: null,
});

const cv: CvContent = {
  kind: 'cv',
  language: 'fr',
  template: 'classic',
  header: { licences: false },
  title: line('title', 'Comptable'),
  summary: null,
  sections: [
    {
      kind: 'experience',
      entries: [
        {
          key: 'experience:1',
          heading: line('experience:1', 'Comptable — Exemple SA'),
          meta: '09/2021 – aujourd’hui · Bruxelles',
          lines: [
            line('fact:1', 'Clôtures mensuelles en 5 jours au lieu de 8.'),
            line('fact:2', 'Encodage de 3 000 factures par an sous Winbooks.'),
          ],
        },
      ],
    },
  ],
};

describe('the translation of a CV', () => {
  it('sends every text of the CV under an identifier, the language first', () => {
    const items = translationItems(cv);
    expect(items.map((item) => [item.id, item.text])).toEqual([
      ['t1', 'Comptable'],
      ['t2', 'Comptable — Exemple SA'],
      ['t3', '09/2021 – aujourd’hui · Bruxelles'],
      ['t4', 'Clôtures mensuelles en 5 jours au lieu de 8.'],
      ['t5', 'Encodage de 3 000 factures par an sous Winbooks.'],
    ]);
    expect(translationUserMessage(items, 'nl')).toMatch(
      /^Langue de traduction : néerlandais\.\n\n<lignes>\nt1 : Comptable\n/u,
    );
  });

  it('blocks a translation that changes a number or adds a name', () => {
    expect(
      checkTranslation(
        'Clôtures mensuelles en 5 jours au lieu de 8.',
        'Maandafsluitingen in 5 dagen in plaats van 8.',
        'nl',
      ),
    ).toMatchObject({ status: 'ok' });
    expect(
      checkTranslation('Clôtures mensuelles en 5 jours.', 'Maandafsluitingen in 4 dagen.', 'nl'),
    ).toMatchObject({ reason: 'number', detail: '4' });
    expect(
      checkTranslation('Encodage de factures.', 'Facturen verwerkt in SAP.', 'nl'),
    ).toMatchObject({ reason: 'name', detail: 'SAP' });
    expect(checkTranslation('Tenue de caisse.', '  ', 'en')).toMatchObject({ reason: 'review' });
  });

  it('puts each translation back with its key and sources; a doubtful date line keeps its original', () => {
    const items = translationItems(cv);
    const translations = new Map([
      ['t1', 'Boekhouder'],
      ['t2', 'Boekhouder — Exemple SA'],
      ['t3', '09/2022 – heden · Brussel'],
      ['t4', 'Maandafsluitingen in 5 dagen in plaats van 8.'],
      ['t5', 'Verwerking van 3 000 facturen per jaar in Winbooks.'],
    ]);
    const checks = new Map(
      items.map((item) => [
        item.id,
        checkTranslation(item.text, translations.get(item.id) ?? '', 'nl'),
      ]),
    );
    const result = translatedCv(cv, items, translations, checks, 'nl');
    expect(result.language).toBe('nl');
    expect(result.title).toMatchObject({ text: 'Boekhouder', origin: 'claude' });
    const [entry] = result.sections[0]!.entries;
    // The date line changed a year: its original stays.
    expect(entry?.meta).toBe('09/2021 – aujourd’hui · Bruxelles');
    expect(entry?.lines[1]).toMatchObject({
      key: 'fact:2',
      text: 'Verwerking van 3 000 facturen per jaar in Winbooks.',
      sources: [{ kind: 'fact' }],
      origin: 'claude',
      check: { status: 'ok' },
    });
    // The original CV is untouched.
    expect(cv.title.text).toBe('Comptable');
  });

  it('asks for one translation per line, no more, no fewer', () => {
    const schema = translationAnswerSchema(['t1', 't2']);
    expect(schema.safeParse({ lines: [{ id: 't1', text: 'x' }] }).success).toBe(false);
    expect(
      schema.safeParse({
        lines: [
          { id: 't1', text: 'x' },
          { id: 't2', text: 'y' },
        ],
      }).success,
    ).toBe(true);
  });
});

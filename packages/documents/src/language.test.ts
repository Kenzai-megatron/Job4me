import { describe, expect, it } from 'vitest';
import { detectLanguage } from './language';

// The language of an announcement (decision D3), on fictitious texts.

describe('the language of an announcement', () => {
  it('tells French, Dutch and English apart by their small words', () => {
    expect(
      detectLanguage(
        'Vous rejoignez une équipe de comptables pour assurer les clôtures et le reporting de notre entreprise.',
      ),
    ).toBe('fr');
    expect(
      detectLanguage(
        'Voor onze klant zoeken wij een boekhouder met ervaring in de afsluitingen. Je werkt in een klein team.',
      ),
    ).toBe('nl');
    expect(
      detectLanguage(
        'You will join our finance team and take care of the monthly closing and the reporting of the company.',
      ),
    ).toBe('en');
  });

  it('means French when a text is too short to tell', () => {
    expect(detectLanguage('Data Analyst (H/F/X)')).toBe('fr');
    expect(detectLanguage('')).toBe('fr');
  });
});

import type { CvContent, DocumentLine, LetterContent, MailContent } from '@job4me/contracts';
import { describe, expect, it } from 'vitest';
import {
  addWorkingDays,
  checkPieces,
  chooseRecipient,
  domainMatchesCompany,
  type DossierPieces,
  evaluate,
  extractAddresses,
  inWindow,
  maySchedule,
  nextInWindow,
  type SendContext,
  weekStart,
} from './index';

// Fictitious employers and addresses only.

const FREE = ['gmail.com', 'outlook.com', 'hotmail.com'];

describe('the recipient', () => {
  it('takes the addresses of the text, once each, without automatic senders', () => {
    expect(
      extractAddresses(
        'Envoyez votre CV à Jobs@Exemple-Retail.be. Copie : jobs@exemple-retail.be, ' +
          'pas à noreply@exemple-retail.be ni à rh@site.invalid.',
      ),
    ).toEqual(['jobs@exemple-retail.be']);
  });

  it("recognizes the employer's domain by its whole name or its brand", () => {
    expect(domainMatchesCompany('exemple-retail.be', 'Exemple Retail')).toBe(true);
    expect(domainMatchesCompany('jobs.exempleretail.com', 'Exemple Retail SA')).toBe(true);
    expect(domainMatchesCompany('exemple.be', 'Exemple Retail')).toBe(true);
    expect(domainMatchesCompany('exemple-group.eu', 'Groupe Exemple')).toBe(true);
    expect(domainMatchesCompany('retail-partners.be', 'Exemple Retail')).toBe(false);
    expect(domainMatchesCompany('gmail.com', 'Exemple Retail')).toBe(false);
    expect(domainMatchesCompany('sa.be', 'SA')).toBe(false);
  });

  it("prefers the employer's address, and says when another one needs Mehdi", () => {
    expect(
      chooseRecipient(
        'Contact : recruteur.exemple@gmail.com ou jobs@exemple-retail.be',
        'Exemple Retail',
        FREE,
      ),
    ).toEqual({
      address: 'jobs@exemple-retail.be',
      reason: 'company_domain',
      candidates: ['recruteur.exemple@gmail.com', 'jobs@exemple-retail.be'],
    });
    expect(chooseRecipient('recruteur.exemple@gmail.com', 'Exemple Retail', FREE)).toMatchObject({
      address: 'recruteur.exemple@gmail.com',
      reason: 'free_mail',
    });
    // An offer that says « send it to this address » gets no free pass: the domain decides.
    expect(
      chooseRecipient('Envoyez le CV à collecte@autre-domaine.example', 'Exemple Retail', FREE),
    ).toMatchObject({ address: 'collecte@autre-domaine.example', reason: 'other_domain' });
    expect(chooseRecipient('Postulez sur notre site.', 'Exemple Retail', FREE)).toEqual({
      address: null,
      reason: 'none',
      candidates: [],
    });
  });
});

describe('the sending window', () => {
  const window = { days: [1, 2, 3, 4, 5], startHour: 8, endHour: 18 };

  it('opens on working days, from 8 to 18, Brussels time', () => {
    // Monday 30 November 2026, 10:00 in Brussels (UTC+1).
    expect(inWindow(new Date('2026-11-30T09:00:00Z'), window)).toBe(true);
    expect(inWindow(new Date('2026-11-30T06:59:00Z'), window)).toBe(false);
    expect(inWindow(new Date('2026-11-30T17:00:00Z'), window)).toBe(false);
    // Saturday.
    expect(inWindow(new Date('2026-12-05T10:00:00Z'), window)).toBe(false);
  });

  it('counts working days, Monday to Friday', () => {
    // Sent on Friday 4 December 2026 at 10:00: 7 working days later is Tuesday 15 December.
    expect(addWorkingDays(new Date('2026-12-04T09:00:00Z'), 7).toISOString()).toBe(
      '2026-12-15T09:00:00.000Z',
    );
    // Sent on Monday: the Wednesday of the next week.
    expect(addWorkingDays(new Date('2026-11-30T09:00:00Z'), 7).toISOString()).toBe(
      '2026-12-09T09:00:00.000Z',
    );
  });

  it('starts the week on Monday at midnight, Brussels time', () => {
    // Wednesday 2 December 2026, 15:20 in Brussels: Monday 30 November, 00:00 (UTC+1).
    expect(weekStart(new Date('2026-12-02T14:20:00Z')).toISOString()).toBe(
      '2026-11-29T23:00:00.000Z',
    );
    // Monday at 00:30 is already the new week.
    expect(weekStart(new Date('2026-11-29T23:30:00Z')).toISOString()).toBe(
      '2026-11-29T23:00:00.000Z',
    );
    // Sunday 28 March 2027, after the change to summer time: Monday 22 March, 00:00 (UTC+1).
    expect(weekStart(new Date('2027-03-28T12:00:00Z')).toISOString()).toBe(
      '2027-03-21T23:00:00.000Z',
    );
  });

  it('finds the next opening, across the weekend and the change of time', () => {
    const at = (iso: string) => nextInWindow(new Date(iso), window)?.toISOString();
    expect(at('2026-11-30T09:15:00Z')).toBe('2026-11-30T09:15:00.000Z');
    expect(at('2026-11-30T06:59:30Z')).toBe('2026-11-30T07:00:00.000Z');
    // Friday 18:30, then Monday 08:00.
    expect(at('2026-12-04T17:30:00Z')).toBe('2026-12-07T07:00:00.000Z');
    // Saturday 27 March 2027, the night summer time starts: Monday 08:00 is 06:00 UTC.
    expect(at('2027-03-27T19:00:00Z')).toBe('2027-03-29T06:00:00.000Z');
    expect(nextInWindow(new Date('2026-11-30T09:00:00Z'), { ...window, days: [] })).toBeNull();
  });
});

const line = (key: string, text: string, blocked = false): DocumentLine => ({
  key,
  text,
  sources: [],
  origin: 'template',
  check: blocked ? { status: 'blocked', reason: 'no_source', detail: null } : null,
});

function pieces(overrides: Partial<DossierPieces> = {}): DossierPieces {
  const cv: CvContent = {
    kind: 'cv',
    language: 'fr',
    template: 'classic',
    header: { licences: false },
    title: line('title', 'Comptable'),
    summary: null,
    sections: [],
  };
  const letter: LetterContent = {
    kind: 'letter',
    language: 'fr',
    template: 'classic',
    recipient: line('recipient', 'Exemple Retail'),
    subject: line('subject', 'Candidature au poste « Comptable (H/F/X) »'),
    paragraphs: [{ key: 'opening', lines: [line('opening', 'Madame, Monsieur,')] }],
  };
  const mail: MailContent = {
    kind: 'mail',
    language: 'fr',
    subject: line('subject', 'Candidature : Comptable (H/F/X)'),
    lines: [line('intro', 'Je vous adresse ma candidature.')],
  };
  return {
    status: 'ready',
    language: 'fr',
    offerTitle: 'Comptable (H/F/X)',
    offerCompany: 'Exemple Retail',
    cv,
    letter,
    mail,
    ...overrides,
  };
}

describe('the final check of the pieces', () => {
  it('passes a ready dossier for the right employer and job, in its language', () => {
    expect(checkPieces(pieces())).toEqual([]);
    expect(checkPieces(pieces({ offerCompany: '?' }))).toEqual([]);
  });

  it('refuses a draft, a blocked line, another language, title or employer', () => {
    const base = pieces();
    expect(checkPieces({ ...base, status: 'draft' })).toEqual(['not_ready']);
    expect(
      checkPieces({ ...base, mail: { ...base.mail, lines: [line('x', 'Inventé.', true)] } }),
    ).toEqual(['blocked_line']);
    expect(checkPieces({ ...base, letter: { ...base.letter, language: 'nl' } })).toEqual([
      'language',
    ]);
    expect(checkPieces({ ...base, offerTitle: 'Contrôleur de gestion' })).toEqual([
      'title_missing',
    ]);
    expect(checkPieces({ ...base, offerCompany: 'Autre Entreprise' })).toEqual(['company_missing']);
  });
});

function context(overrides: Partial<SendContext> = {}): SendContext {
  return {
    rules: {
      automatic: false,
      testMode: false,
      minScore: 85,
      window: { days: [1, 2, 3, 4, 5], startHour: 8, endHour: 18 },
      cancelDelayMinutes: 30,
      companyIntervalDays: 90,
      excludedKeywords: ['intérim'],
      attachDocx: false,
    },
    weeklyQuota: 10,
    stopped: false,
    suspended: false,
    sentThisWeek: 0,
    mailboxReady: true,
    recipient: {
      address: 'jobs@exemple-retail.be',
      reason: 'company_domain',
      candidates: ['jobs@exemple-retail.be'],
    },
    pieces: [],
    excludedCompany: false,
    offerText: 'Comptable (H/F/X) Clôtures mensuelles et reporting.',
    score: { value: 90, method: 'claude_detailed', confidence: 'normal' },
    companyContactedAt: null,
    now: new Date('2026-11-30T09:00:00Z'),
    ...overrides,
  };
}

describe('the rules', () => {
  it('let a mail leave on its own only when every rule passes', () => {
    const clear = evaluate(context());
    expect(clear).toEqual({ guards: [], gates: [] });
    expect(maySchedule(clear, false)).toBe(true);
  });

  it('hold every mail on a guard, approved or not', () => {
    const guarded = (overrides: Partial<SendContext>) => {
      const evaluation = evaluate(context(overrides));
      expect(maySchedule(evaluation, true)).toBe(false);
      return evaluation.guards.map((guard) => guard.name);
    };
    expect(guarded({ stopped: true })).toEqual(['stopped']);
    expect(guarded({ suspended: true })).toEqual(['suspended']);
    expect(guarded({ sentThisWeek: 10 })).toEqual(['quota']);
    expect(guarded({ mailboxReady: false })).toEqual(['mailbox']);
    expect(guarded({ recipient: { address: null, reason: 'none', candidates: [] } })).toEqual([
      'recipient',
    ]);
    expect(guarded({ excludedCompany: true })).toEqual(['excluded_company']);
    expect(guarded({ offerText: 'Mission en INTERIM' })).toEqual(['excluded_keyword']);
    expect(guarded({ pieces: ['not_ready', 'blocked_line'] })).toEqual(['pieces', 'pieces']);
  });

  it('count only real mails against the quota: test mails reach nobody else', () => {
    const evaluation = evaluate(
      context({ sentThisWeek: 10, rules: { ...context().rules, testMode: true } }),
    );
    expect(evaluation.guards).toEqual([]);
  });

  it('leave the gates to Mehdi: shown when he approves, never skipped in silence', () => {
    const gated = evaluate(
      context({
        score: { value: 72, method: 'rules', confidence: 'low' },
        companyContactedAt: new Date('2026-10-15T09:00:00Z'),
        recipient: {
          address: 'recruteur.exemple@gmail.com',
          reason: 'free_mail',
          candidates: ['recruteur.exemple@gmail.com'],
        },
      }),
    );
    expect(gated.guards).toEqual([]);
    expect(gated.gates.map((gate) => gate.name)).toEqual([
      'score',
      'confidence',
      'company_contacted',
      'recipient_doubt',
    ]);
    expect(maySchedule(gated, false)).toBe(false);
    expect(maySchedule(gated, true)).toBe(true);
    // 90 days later, the employer may hear from Mehdi again.
    expect(
      evaluate(context({ companyContactedAt: new Date('2026-08-31T09:00:00Z') })).gates,
    ).toEqual([]);
  });
});

import type { DocumentLanguage } from '@job4me/contracts';
import { labelsOf } from './labels';

// The follow-up of an application by mail (ADR 0025): a short mail from a template, in the
// application's language. It names the job and the date the application left, nothing else, unless
// Mehdi adopted a draft of the coach whose every sentence passed the check (ADR 0027).

export interface FollowUp {
  subject: string;
  text: string;
}

export function buildFollowUp(input: {
  language: DocumentLanguage;
  title: string;
  /** The subject of the mail it follows, answered in the same thread. */
  subject: string;
  sentAt: Date;
  name: string | null;
  /** The coach's draft Mehdi adopted, checked (ADR 0027): in place of the template's sentence. */
  body?: string | null;
}): FollowUp {
  const formulas = labelsOf(input.language).formulas;
  const date = new Intl.DateTimeFormat(formulas.locale, {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Brussels',
  }).format(input.sentAt);
  const lines = [
    formulas.greeting,
    '',
    input.body?.trim() || formulas.followUp(input.title, date),
    formulas.mailClosing,
    '',
    formulas.mailSignoff,
    ...(input.name ? [input.name] : []),
  ];
  return {
    subject: input.subject.startsWith('Re: ') ? input.subject : `Re: ${input.subject}`,
    text: lines.join('\n'),
  };
}

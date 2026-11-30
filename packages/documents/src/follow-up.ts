import type { DocumentLanguage } from '@job4me/contracts';
import { labelsOf } from './labels';

// The follow-up of an application by mail (ADR 0025): a short mail from a template, never from
// the AI, in the application's language. It names the job and the date the application left,
// nothing else: there is nothing in it to check.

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
    formulas.followUp(input.title, date),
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

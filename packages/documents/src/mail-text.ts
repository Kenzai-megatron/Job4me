import type { MailContent } from '@job4me/contracts';

/**
 * The mail as it is copied or sent (phase 4 and 5): a blank line before the application, the
 * attachments and the sign-off, then Mehdi's name. The screen and the queue share it.
 */
export function mailText(content: MailContent, name: string | null): string {
  const breaks = new Set(['application', 'attachments', 'signoff']);
  const parts: string[] = [];
  for (const line of content.lines) {
    if (breaks.has(line.key) && parts.length > 0) parts.push('');
    parts.push(line.text);
  }
  if (name) parts.push(name);
  return parts.join('\n');
}

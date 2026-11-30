import MailComposer from 'nodemailer/lib/mail-composer';
import { MailError } from './errors';

/** A file attached to a mail: the dossier's CV and letter, rendered at sending time (lot 3). */
export interface Attachment {
  filename: string;
  contentType: string;
  content: Buffer;
}

/** A mail Job4me sends: plain text only, from Mehdi's mailbox or the development sender. */
export interface OutgoingMail {
  from: { name?: string; address: string };
  to: string;
  subject: string;
  text: string;
  attachments?: readonly Attachment[];
  /** A follow-up (lot 4): the Gmail thread and the Message-ID it answers. */
  threadId?: string;
  inReplyTo?: string;
  /** The Message-ID header of this mail, kept so that a follow-up can answer it. */
  messageId?: string;
}

/** One plain address, without a display name, a list or a line break. */
const ADDRESS = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]+$/;
const LINE_BREAK = /[\r\n]/;

export function isPlainAddress(value: string): boolean {
  return value.length <= 254 && ADDRESS.test(value);
}

/**
 * The message in RFC 5322 form. No header value may carry a line break (no header injection),
 * and attachments only come from memory: never a path or a URL to read.
 */
export async function buildMessage(mail: OutgoingMail, now: Date = new Date()): Promise<Buffer> {
  if (!isPlainAddress(mail.from.address) || !isPlainAddress(mail.to)) {
    throw new MailError('invalid_message');
  }
  for (const value of [
    mail.from.name ?? '',
    mail.subject,
    mail.inReplyTo ?? '',
    mail.messageId ?? '',
  ]) {
    if (LINE_BREAK.test(value)) throw new MailError('invalid_message');
  }
  const composer = new MailComposer({
    from: mail.from.name ? { name: mail.from.name, address: mail.from.address } : mail.from.address,
    to: mail.to,
    subject: mail.subject,
    text: mail.text,
    date: now,
    ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo, references: mail.inReplyTo } : {}),
    ...(mail.messageId ? { messageId: mail.messageId } : {}),
    attachments: (mail.attachments ?? []).map((attachment) => ({
      filename: attachment.filename,
      contentType: attachment.contentType,
      content: attachment.content,
    })),
  });
  return composer.compile().build();
}

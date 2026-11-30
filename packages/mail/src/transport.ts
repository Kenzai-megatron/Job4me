import nodemailer from 'nodemailer';
import { buildMessage, type OutgoingMail } from './message';

/** Gmail in production, Mailpit in development, simulated in tests (ADR 0023). */
export type TransportKind = 'gmail' | 'mailpit' | 'simulated';

export interface SentMail {
  /** Gmail's message id, or the Message-ID header elsewhere. */
  messageId: string;
  /** Gmail's thread id, for the follow-up in the same thread (lot 4). */
  threadId: string | null;
}

export interface MailTransport {
  readonly kind: TransportKind;
  /** Gmail needs the access token of the sending mailbox; the other transports ignore it. */
  send(mail: OutgoingMail, auth?: { accessToken: string }): Promise<SentMail>;
}

export interface SimulatedTransport extends MailTransport {
  readonly kind: 'simulated';
  /** Every mail "sent", built as it would leave, for tests to read. */
  readonly sent: { mail: OutgoingMail; raw: Buffer }[];
}

/** Tests and CI: nothing leaves the process. */
export function simulatedTransport(): SimulatedTransport {
  const sent: { mail: OutgoingMail; raw: Buffer }[] = [];
  return {
    kind: 'simulated',
    sent,
    async send(mail) {
      const raw = await buildMessage(mail);
      sent.push({ mail, raw });
      return { messageId: `simulated-${sent.length}`, threadId: `simulated-thread-${sent.length}` };
    },
  };
}

/** Development: Mailpit on this machine; the configuration accepts no other host (CLAUDE.md). */
export function mailpitTransport(smtp: { host: string; port: number }): MailTransport {
  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: false,
    ignoreTLS: true,
  });
  return {
    kind: 'mailpit',
    async send(mail) {
      const raw = await buildMessage(mail);
      const info = await transporter.sendMail({
        envelope: { from: mail.from.address, to: [mail.to] },
        raw,
      });
      return { messageId: String(info.messageId ?? ''), threadId: null };
    },
  };
}

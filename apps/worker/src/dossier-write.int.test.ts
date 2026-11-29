import { randomBytes } from 'node:crypto';
import { loadConfig, type Settings } from '@job4me/config';
import {
  cvContentSchema,
  documentContentSchema,
  type LetterContent,
  letterContentSchema,
  type MailContent,
  mailContentSchema,
} from '@job4me/contracts';
import {
  adaptLayout,
  buildLetter,
  buildMail,
  buildMasterCv,
  EMPTY_LAYOUT,
} from '@job4me/documents';
import { and, connect, eq, loadCvProfile, schema, withUser } from '@job4me/db';
import { createTestDatabase, type TestDatabase } from '@job4me/db/testing';
import { createLogger } from '@job4me/logger';
import { aadFor, deriveKey, encrypt } from '@job4me/security';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAiService } from './ai/service';
import { TRANSLATION_PROMPT } from './ai/translation';
import { WRITING_PROMPT } from './ai/writing';
import { writeDossier } from './jobs/dossier-write';

// The writing of a dossier by Claude (ADR 0022) and its checks (ADR 0021), on a simulated
// transport: what is sent, what comes back, which lines stay blocked. A fictitious profile only.

let database: TestDatabase;
let handle: ReturnType<typeof connect>;
let settings: Settings;
const logger = createLogger({ name: 'test', level: 'silent' });

beforeAll(async () => {
  database = await createTestDatabase('dossier_write');
  handle = connect(database.appUrl, { max: 3 });
  settings = structuredClone(loadConfig().settings);
  settings.ai.maxRetries = 0;
});

afterAll(async () => {
  await handle?.close();
  await database?.drop();
});

const IDENTITY = {
  fullName: 'Alex Exemple',
  email: 'alex.exemple@example.org',
  phone: '+32 470 12 34 56',
  commune: 'Schaerbeek',
};

/** A fictitious candidate and a dossier waiting for its writing, built as the API builds it. */
async function dossier(status: 'queued' | 'idle' = 'queued') {
  const [user] = await handle.db
    .insert(schema.users)
    .values({
      email: `dossier-${randomBytes(4).toString('hex')}@example.org`,
      displayName: 'Alex',
      webauthnUserHandle: randomBytes(32),
    })
    .returning();
  const userId = user!.id;
  return withUser(handle.db, userId, async (tx) => {
    await tx.insert(schema.profileIdentities).values({
      userId,
      ciphertext: encrypt(
        deriveKey(randomBytes(32), 'identity'),
        JSON.stringify({ ...IDENTITY, drivingLicences: [], transport: [] }),
        aadFor('profile_identity', 'ciphertext', userId),
      ),
    });
    const [job] = await tx
      .insert(schema.targetJobs)
      .values({ userId, title: 'Comptable', position: 0 })
      .returning();
    const [experience] = await tx
      .insert(schema.experiences)
      .values({
        userId,
        title: 'Comptable',
        employer: 'Exemple SA',
        startMonth: '2021-09',
        current: true,
      })
      .returning();
    await tx.insert(schema.facts).values({
      userId,
      text: 'Encodage de 3 000 factures par an sous Winbooks.',
      experienceId: experience!.id,
    });
    await tx.insert(schema.skills).values({ userId, name: 'Winbooks', level: 'expert', years: 4 });
    const profile = (await loadCvProfile(tx, userId, job!.id))!;
    const offer = { title: 'Comptable (H/F/X)', company: 'Exemple Retail' };
    const adapted = adaptLayout(profile, EMPTY_LAYOUT, offer.title);
    const cv = buildMasterCv(profile, adapted.layout, { language: 'fr', template: 'classic' });
    const input = {
      profile,
      practical: { motivations: null, availableFrom: null },
      offer,
      cv,
      adapted,
      today: '2026-11-29',
    };
    const [row] = await tx
      .insert(schema.dossiers)
      .values({
        userId,
        offerTitle: offer.title,
        offerCompany: offer.company,
        relevance: { facts: 0, skills: 0 },
        writingStatus: status,
        writingAt: new Date(),
      })
      .returning();
    const ids: Record<string, string> = {};
    for (const [kind, content] of [
      ['cv', cv],
      ['letter', buildLetter(input)],
      ['mail', buildMail(input)],
    ] as const) {
      const [document] = await tx
        .insert(schema.documents)
        .values({ userId, dossierId: row!.id, kind, currentVersion: 1 })
        .returning();
      await tx.insert(schema.documentVersions).values({
        userId,
        documentId: document!.id,
        number: 1,
        origin: kind === 'cv' ? 'profile' : 'template',
        content: documentContentSchema.parse(content) as Record<string, unknown>,
      });
      ids[kind] = document!.id;
    }
    return { userId, dossierId: row!.id, letterId: ids.letter!, mailId: ids.mail! };
  });
}

interface Sent {
  model: string;
  system: string;
  user: string;
}
type Reply = { status: number } | { answer: unknown };

/** A transport answering like the Messages API. */
function fakeClaude(respond: (request: Sent) => Reply) {
  const sent: Sent[] = [];
  const fetch = (async (_input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as {
      model: string;
      system: Array<{ text: string }>;
      messages: Array<{ content: string }>;
    };
    const request = {
      model: body.model,
      system: body.system[0]?.text ?? '',
      user: body.messages[0]?.content ?? '',
    };
    sent.push(request);
    const reply = respond(request);
    const headers = { 'content-type': 'application/json', 'request-id': `req_${sent.length}` };
    if ('status' in reply) {
      return new Response(
        JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'down' } }),
        { status: reply.status, headers },
      );
    }
    return new Response(
      JSON.stringify({
        id: `msg_${sent.length}`,
        type: 'message',
        role: 'assistant',
        model: body.model,
        content: [{ type: 'text', text: JSON.stringify(reply.answer) }],
        stop_reason: 'end_turn',
        stop_sequence: null,
        usage: {
          input_tokens: 900,
          output_tokens: 400,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0,
        },
      }),
      { status: 200, headers },
    );
  }) as typeof globalThis.fetch;
  return { fetch, sent };
}

/** What Claude Sonnet writes: one sentence names a tool the profile does not hold. */
const WRITTEN = {
  letter: {
    paragraphs: [
      {
        sentences: [
          {
            text: 'Votre offre de comptable chez Exemple Retail retient mon attention.',
            facts: ['o1'],
          },
        ],
      },
      {
        sentences: [
          {
            text: 'Chez Exemple SA, j’encode 3 000 factures par an sous Winbooks.',
            facts: ['f1', 'e1'],
          },
          { text: 'J’ai aussi mené un audit sous SAP.', facts: ['f1'] },
        ],
      },
    ],
  },
  mail: {
    sentences: [
      { text: 'Je suis comptable chez Exemple SA et j’aime les chiffres.', facts: ['e1'] },
    ],
  },
};

/** Claude Haiku: every sentence supported, but the one that adds a taste for figures. */
function judged(request: Sent): Reply {
  const ids = [...request.user.matchAll(/^(r\d+) : « (.*) »$/gmu)];
  return {
    answer: {
      verdicts: ids.map((match) => ({
        id: match[1]!,
        supported: !match[2]!.includes('aime les chiffres'),
        reason: match[2]!.includes('aime les chiffres') ? 'ajoute un goût pour les chiffres' : null,
      })),
    },
  };
}

function service(transport: ReturnType<typeof fakeClaude> | null) {
  return createAiService({
    db: handle.db,
    settings,
    logger,
    apiKey: transport ? 'sk-ant-test-not-a-real-key' : undefined,
    ...(transport ? { fetch: transport.fetch } : {}),
  });
}

const write = (
  transport: ReturnType<typeof fakeClaude> | null,
  job: { userId: string; dossierId: string; language?: 'fr' | 'nl' | 'en' },
) => writeDossier({ db: handle.db, ai: service(transport), settings, logger }, job);

async function current(userId: string, documentId: string) {
  return withUser(handle.db, userId, async (tx) => {
    const [document] = await tx
      .select()
      .from(schema.documents)
      .where(eq(schema.documents.id, documentId));
    const [version] = await tx
      .select()
      .from(schema.documentVersions)
      .where(
        and(
          eq(schema.documentVersions.documentId, documentId),
          eq(schema.documentVersions.number, document!.currentVersion),
        ),
      );
    return version!;
  });
}

async function writingOf(userId: string, dossierId: string) {
  const [row] = await withUser(handle.db, userId, (tx) =>
    tx.select().from(schema.dossiers).where(eq(schema.dossiers.id, dossierId)),
  );
  return { status: row!.writingStatus, error: row!.writingError };
}

describe('the writing of a dossier by Claude', () => {
  it('adds a version of the letter and of the mail, every sentence checked, the doubtful ones blocked', async () => {
    const job = await dossier();
    const claude = fakeClaude((request) =>
      request.model === settings.ai.documents.writing.model ? { answer: WRITTEN } : judged(request),
    );
    await write(claude, job);

    expect(await writingOf(job.userId, job.dossierId)).toEqual({ status: 'idle', error: null });
    expect(claude.sent.map((request) => request.model)).toEqual([
      settings.ai.documents.writing.model,
      settings.ai.documents.check.model,
    ]);
    const [writing] = claude.sent;
    expect(writing!.system).toBe(WRITING_PROMPT);
    expect(writing!.user).toContain('f1 : Encodage de 3 000 factures par an sous Winbooks.');
    // The identity never leaves.
    for (const value of Object.values(IDENTITY)) expect(writing!.user).not.toContain(value);

    const letterVersion = await current(job.userId, job.letterId);
    expect(letterVersion).toMatchObject({ number: 2, origin: 'claude' });
    const letter: LetterContent = letterContentSchema.parse(letterVersion.content);
    const lines = letter.paragraphs.flatMap((paragraph) => paragraph.lines);
    expect(lines.map((line) => [line.key, line.origin, line.check?.status ?? null])).toEqual([
      ['greeting', 'template', null],
      ['line:1-1', 'claude', 'ok'],
      ['line:2-1', 'claude', 'ok'],
      ['line:2-2', 'claude', 'blocked'],
      ['closing', 'template', null],
      ['signoff', 'template', null],
    ]);
    expect(lines.find((line) => line.key === 'line:2-2')?.check).toMatchObject({
      reason: 'name',
      detail: 'SAP',
    });
    const mail: MailContent = mailContentSchema.parse(
      (await current(job.userId, job.mailId)).content,
    );
    expect(mail.lines.find((line) => line.key === 'line:0-1')?.check).toMatchObject({
      status: 'blocked',
      reason: 'review',
      detail: 'ajoute un goût pour les chiffres',
    });
    // Two calls in the log, under their usages; never the content.
    const calls = await withUser(handle.db, job.userId, (tx) =>
      tx.select().from(schema.aiCalls).where(eq(schema.aiCalls.userId, job.userId)),
    );
    expect(calls.map((call) => [call.usage, call.status]).sort()).toEqual([
      ['document_check', 'succeeded'],
      ['document_writing', 'succeeded'],
    ]);
  });

  it('keeps Claude’s lines blocked when the review could not run', async () => {
    const job = await dossier();
    const claude = fakeClaude((request) =>
      request.model === settings.ai.documents.writing.model ? { answer: WRITTEN } : { status: 500 },
    );
    await write(claude, job);
    const letter = letterContentSchema.parse((await current(job.userId, job.letterId)).content);
    const claudeLines = letter.paragraphs
      .flatMap((paragraph) => paragraph.lines)
      .filter((line) => line.origin === 'claude');
    expect(claudeLines.map((line) => line.check?.status)).toEqual([
      'blocked',
      'blocked',
      'blocked',
    ]);
    expect(claudeLines[0]?.check).toMatchObject({ reason: 'review', detail: null });
  });

  it('tells why when Claude could not write, and changes no document', async () => {
    const job = await dossier();
    await write(null, job);
    expect(await writingOf(job.userId, job.dossierId)).toEqual({
      status: 'failed',
      error: 'ai_disabled',
    });
    expect((await current(job.userId, job.letterId)).number).toBe(1);
  });

  it('never writes a dossier whose writing was not asked for', async () => {
    const job = await dossier('idle');
    const claude = fakeClaude(() => ({ answer: WRITTEN }));
    await write(claude, job);
    expect(claude.sent).toEqual([]);
    expect((await current(job.userId, job.letterId)).number).toBe(1);
  });

  it('writes in Dutch and translates the CV line by line, a changed number blocked', async () => {
    const job = await dossier();
    const claude = fakeClaude((request) => {
      if (request.system === TRANSLATION_PROMPT) {
        const lines = [...request.user.matchAll(/^(t\d+) : (.*)$/gmu)];
        return {
          answer: {
            lines: lines.map((match) => ({
              id: match[1]!,
              text: match[2]!.includes('3 000')
                ? match[2]!.replace('3 000', '4 000')
                : `${match[2]!} (nl)`,
            })),
          },
        };
      }
      if (request.model === settings.ai.documents.writing.model) return { answer: WRITTEN };
      return judged(request);
    });
    await write(claude, { userId: job.userId, dossierId: job.dossierId, language: 'nl' });

    const letter = letterContentSchema.parse((await current(job.userId, job.letterId)).content);
    expect(letter.language).toBe('nl');
    expect(letter.paragraphs[0]?.lines[0]?.text).toBe('Geachte heer, mevrouw,');
    const cvId = await withUser(handle.db, job.userId, async (tx) => {
      const [document] = await tx
        .select()
        .from(schema.documents)
        .where(and(eq(schema.documents.dossierId, job.dossierId), eq(schema.documents.kind, 'cv')));
      return document!.id;
    });
    const version = await current(job.userId, cvId);
    expect(version).toMatchObject({ number: 2, origin: 'claude' });
    const cv = cvContentSchema.parse(version.content);
    expect(cv.language).toBe('nl');
    expect(cv.title).toMatchObject({
      text: 'Comptable (nl)',
      origin: 'claude',
      check: { status: 'ok' },
    });
    const fact = cv.sections
      .flatMap((section) => section.entries.flatMap((entry) => entry.lines))
      .find((line) => line.key.startsWith('fact:'));
    expect(fact?.check).toMatchObject({ status: 'blocked', reason: 'number', detail: '4000' });
  });
});

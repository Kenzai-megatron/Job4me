import { describe, expect, it } from 'vitest';
import { type ConnectorContext, eachKeyword } from './connector';
import { CollectError } from './errors';
import { demoConnector } from './sources/demo';
import { fakeNetwork, runConnector } from './testing';

// The keyword in progress (ADR 0028): each offer handed over during a search carries it.

describe('eachKeyword', () => {
  it('announces each keyword before its search, and none after', async () => {
    const seen: Array<string | null> = [];
    const context = {
      keywords: ['comptable', 'fiscaliste'],
      searching: (keyword: string | null) => seen.push(keyword),
      warn: () => undefined,
    } as unknown as ConnectorContext;
    await eachKeyword(context, () => Promise.resolve());
    expect(seen).toEqual(['comptable', 'fiscaliste', null]);
  });

  it('announces none after a failure that stops the source', async () => {
    const seen: Array<string | null> = [];
    const context = {
      keywords: ['comptable', 'fiscaliste'],
      searching: (keyword: string | null) => seen.push(keyword),
      warn: () => undefined,
    } as unknown as ConnectorContext;
    await expect(
      eachKeyword(context, () => Promise.reject(new CollectError('blocked', 429))),
    ).rejects.toThrow();
    expect(seen).toEqual(['comptable', null]);
  });

  it('gives each offer the keyword that found it', async () => {
    const { fetch } = fakeNetwork(() => new Response('', { status: 404 }));
    const result = await runConnector(demoConnector, {
      fetch,
      keywords: ['comptable', 'fiscaliste'],
    });
    expect(result.keywords).toEqual([
      'comptable',
      'comptable',
      'comptable',
      'fiscaliste',
      'fiscaliste',
      'fiscaliste',
    ]);
  });
});

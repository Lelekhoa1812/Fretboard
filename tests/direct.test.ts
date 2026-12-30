import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { APICallError } from 'ai';
import { DIRECT_PROVIDERS, directModels, keysFor } from '@/lib/agent/direct';
import { chainDown, isRejected, recordChainFailure, resetHealth } from '@/lib/agent/health';
import { fallbackModel } from '@/lib/agent/models';
import { readPages, searchKeys, webSearch } from '@/lib/agent/search';

const down = () => new APICallError({ message: 'bad gateway', url: 'x', requestBodyValues: {}, statusCode: 503, isRetryable: true });
const text = (t: string) => [{ type: 'text-start', id: '1' }, { type: 'text-delta', id: '1', delta: t }, { type: 'text-end', id: '1' }, { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage: {} }];
const model = (id: string, asked: string[], says: string | null): any => ({
  specificationVersion: 'v4', provider: 't', modelId: id, supportedUrls: {},
  doStream: async () => {
    asked.push(id);
    if (says === null) throw down();
    return { stream: new ReadableStream({ start(c) { for (const p of text(says)) c.enqueue(p); c.close(); } }) };
  },
  doGenerate: async () => {
    asked.push(id);
    if (says === null) throw down();
    return { content: [{ type: 'text', text: says }], finishReason: { unified: 'stop', raw: 'stop' }, usage: {}, warnings: [] };
  },
});
const drain = async (m: any) => {
  const { stream } = await m.doStream({ prompt: [] });
  let out = '';
  for await (const p of stream as any) if (p.type === 'text-delta') out += p.delta;
  return out;
};

describe('provider keys', () => {
  it('reads numbered keys then the bare name, once each, skipping blanks', () => {
    expect(keysFor('K', { K_1: 'a', K_2: ' ', K_3: 'a', K_4: 'b', K: 'c' })).toEqual(['a', 'b', 'c']);
    expect(keysFor('K', {})).toEqual([]);
  });

  it('lets later search slots take a turn instead of always using the first two keys', () => {
    const env = { TAVILY_API_KEY_1: 'one', TAVILY_API_KEY_2: 'two', TAVILY_API_KEY_7: 'seven' };
    expect(searchKeys('TAVILY_API_KEY', env, 0)).toEqual(['one', 'two']);
    expect(searchKeys('TAVILY_API_KEY', env, 2)).toEqual(['seven', 'one']);
  });

  it('offers nothing without keys or when switched off, and never puts a key in an id', () => {
    expect(directModels({})).toEqual([]);
    const env = { GEMINI_API_KEY_1: 'secret-one', GEMINI_API_KEY_2: 'secret-two', GEMINI_API_KEY_3: 'secret-three', MISTRAL_API_KEY_1: 'secret-four' };
    expect(directModels({ ...env, COACH_DIRECT: 'off' })).toEqual([]);
    const models = directModels(env);
    expect(models).toHaveLength(3);
    expect(models.every((m) => m.id.startsWith('direct:') && !m.id.includes('secret'))).toBe(true);
    expect(models.at(-1)!.id).toContain('mistral');
    expect(DIRECT_PROVIDERS.every((p) => p.baseURL.startsWith('https://'))).toBe(true);
  });

  it('gives a refused key’s place to one that works, and asks it again after an hour', async () => {
    resetHealth();
    const env = { GEMINI_API_KEY_1: 'a', GEMINI_API_KEY_2: 'b', GEMINI_API_KEY_3: 'c' };
    const bad = 'direct:google/gemini-3.5-flash-lite#2';
    const refuses = { ...model('bad', [], null), doStream: async () => { throw new APICallError({ message: 'Forbidden', url: 'x', requestBodyValues: {}, statusCode: 403, isRetryable: false }); } };
    const m = fallbackModel([], { resolve: () => { throw new Error('unused'); }, direct: [{ id: bad, resolve: () => refuses }, { id: 'direct:ok#1', resolve: () => model('ok', [], 'hi') }] });
    expect(await drain(m)).toBe('hi');
    for (let i = 0; i < 6; i++) {
      const ids = directModels(env).map((d) => d.id);
      expect(ids).toHaveLength(2);
      expect(ids).not.toContain(bad);
    }
    expect(isRejected(bad, Date.now() + 61 * 60_000)).toBe(false);
    resetHealth();
  });

  it('starts each request at the next key, so the keys share the load', () => {
    const env = { GEMINI_API_KEY_1: 'a', GEMINI_API_KEY_2: 'b', GEMINI_API_KEY_3: 'c' };
    const firsts = [0, 1, 2].map(() => directModels(env)[0].id);
    expect(new Set(firsts).size).toBe(3);
  });
});

describe('FreeRouter first, providers behind it', () => {
  beforeEach(() => resetHealth());
  const ids = ['a', 'b'];
  const make = (asked: string[], gateway: string | null, direct: string | null) => {
    const seen: string[] = [];
    const m = fallbackModel(ids, { resolve: (id) => model(id, asked, gateway), direct: [{ id: 'direct:google/x#1', resolve: () => model('direct', asked, direct) }], onModelSelected: (id) => seen.push(id) });
    return { m, seen };
  };

  it('asks only FreeRouter while it answers', async () => {
    const asked: string[] = [];
    const { m, seen } = make(asked, 'hello', 'direct answer');
    expect(await drain(m)).toBe('hello');
    expect(asked).toEqual(['a']);
    expect(seen).toEqual(['a']);
  });

  it('answers from a provider when every FreeRouter model fails, and records the outage', async () => {
    const asked: string[] = [];
    const { m, seen } = make(asked, null, 'direct answer');
    expect(await drain(m)).toBe('direct answer');
    expect(asked).toEqual(['a', 'b', 'direct']);
    expect(seen).toEqual(['direct:google/x#1']);
    expect(chainDown(ids)).toBe(true);
    // The next request goes straight to the provider.
    asked.length = 0;
    const out = await (m as any).doGenerate({ prompt: [] });
    expect(out.content[0].text).toBe('direct answer');
    expect(asked).toEqual(['direct']);
  });

  it('probes FreeRouter last during an outage, and an answer from it ends the outage', async () => {
    recordChainFailure(ids);
    const asked: string[] = [];
    const { m } = make(asked, 'back again', null);
    expect(await drain(m)).toBe('back again');
    expect(asked).toEqual(['direct', 'a']);
    expect(chainDown(ids)).toBe(false);
  });

  it('leaves slow FreeRouter models for a provider once their share of the time is spent', async () => {
    const asked: string[] = [];
    const slow = (id: string) => ({ ...model(id, asked, null), doStream: async () => { asked.push(id); await new Promise((r) => setTimeout(r, 30)); throw down(); } });
    const m = fallbackModel(['a', 'b', 'c'], { resolve: slow as any, gatewayBudgetMs: 20, direct: [{ id: 'direct:g/x#1', resolve: () => model('direct', asked, 'ok') }] });
    expect(await drain(m)).toBe('ok');
    expect(asked).toEqual(['a', 'direct']);
  });

  it('fails as before when nothing answers', async () => {
    const { m } = make([], null, null);
    await expect(drain(m)).rejects.toThrow();
  });
});

describe('search and reading without the gateway', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.FREE_ROUTER_API_URL = 'https://gw.example.com/v1';
    process.env.FREE_ROUTER_API_KEY = 'gw';
    process.env.EXA_API_KEY_1 = 'exa-key';
    process.env.TAVILY_API_KEY_1 = 'tav-key';
  });
  afterEach(() => { process.env = { ...env }; });
  const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

  it('asks the services directly when the gateway fails, in order, and drops unusable rows', async () => {
    const urls: string[] = [];
    const out = await webSearch('capo', { fetchImpl: (async (u: string) => {
      urls.push(u);
      if (u.includes('gw.example')) return reply(503, {});
      if (u.includes('exa')) return reply(402, {});
      return reply(200, { results: [{ title: 'T', url: 'https://a.com', content: 'snippet' }, { title: 'bad', url: 'javascript:1' }] });
    }) as any });
    expect(out).toMatchObject({ ok: true, model: 'direct:tavily', hits: [{ title: 'T', url: 'https://a.com', highlights: ['snippet'] }] });
    expect(out.ok && out.hits).toHaveLength(1);
    expect(urls.filter((u) => u.includes('gw.example'))).toHaveLength(3);
  });

  it('keeps the gateway answer when it has one', async () => {
    const urls: string[] = [];
    await webSearch('capo', { fetchImpl: (async (u: string) => { urls.push(u); return reply(200, { data: [] }); }) as any });
    expect(urls).toHaveLength(1);
  });

  it('still asks the gateway first when the clock moves on between steps', async () => {
    // 60% of 29,999 ms is not a whole number, and AbortSignal.timeout refuses one that is not.
    let t = 1_000_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => t++);
    const urls: string[] = [];
    try {
      const out = await webSearch('capo', { fetchImpl: (async (u: string) => { urls.push(u); return reply(200, { data: [] }); }) as any });
      expect(out).toMatchObject({ ok: true, model: 'exa/search' });
    } finally {
      clock.mockRestore();
    }
    expect(urls).toEqual(['https://gw.example.com/v1/search']);
  });

  it('reads a page itself when the gateway cannot', async () => {
    delete process.env.FREE_ROUTER_API_KEY;
    const got = await readPages(['https://a.com/x', 'https://b.com/y'], { maxChars: 4, fetchPageImpl: async (u) => (u.includes('a.com') ? 'chords' : null) });
    expect([...got]).toEqual([['https://a.com/x', 'chor']]);
  });
});

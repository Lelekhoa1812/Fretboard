import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { webSearch } from '@/lib/agent/search';

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('web search through the gateway', () => {
  const env = { ...process.env };
  beforeEach(() => {
    process.env.FREE_ROUTER_API_URL = 'https://gw.test/v1';
    process.env.FREE_ROUTER_API_KEY = 'test-key'; // scan: fixture
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it('returns hits and sends the documented body', async () => {
    let sent: any;
    const out = await webSearch('a song chords', { readResults: 2, fetchImpl: (async (_u: string, init: any) => { sent = JSON.parse(init.body); return reply(200, { data: [{ title: 'T', url: 'https://x.test/a', page: 'G C' }] }); }) as any });
    expect(out).toMatchObject({ ok: true, model: 'exa/search', hits: [{ url: 'https://x.test/a', page: 'G C' }] });
    expect(sent).toMatchObject({ model: 'exa/search', query: 'a song chords', num_results: 5, read_results: 2 });
  });

  it('drops page reading when the key lacks the extract scope', async () => {
    const bodies: any[] = [];
    const out = await webSearch('q', { readResults: 2, fetchImpl: (async (_u: string, init: any) => { const b = JSON.parse(init.body); bodies.push(b); return b.read_results ? reply(403, { error: { code: 'insufficient_scope', param: 'read_results' } }) : reply(200, { data: [] }); }) as any });
    expect(out.ok).toBe(true);
    expect(bodies[1].read_results).toBeUndefined();
  });

  it('says plainly when the key may not search', async () => {
    const out = await webSearch('q', { fetchImpl: (async () => reply(403, { error: { code: 'insufficient_scope' } })) as any });
    expect(out).toMatchObject({ ok: false, reason: 'not_allowed' });
  });

  it('tries the next search model when one is missing', async () => {
    const models: string[] = [];
    const out = await webSearch('q', { fetchImpl: (async (_u: string, init: any) => { const m = JSON.parse(init.body).model; models.push(m); return m === 'exa/search' ? reply(404, { error: { code: 'model_not_found' } }) : reply(200, { data: [] }); }) as any });
    expect(out).toMatchObject({ ok: true, model: 'tavily/search' });
    expect(models).toEqual(['exa/search', 'tavily/search']);
  });

  it('is not configured without gateway settings', async () => {
    delete process.env.FREE_ROUTER_API_KEY;
    expect(await webSearch('q')).toMatchObject({ ok: false, reason: 'not_configured' });
  });
});

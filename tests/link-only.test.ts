import { describe, expect, it, vi } from 'vitest';
import { linkOnly } from '@/lib/songs/linkonly';
import { readPages, webSearch } from '@/lib/agent/search';
import { fetchPage } from '@/lib/agent/fetchpage';

describe('sites the app links to but never reads', () => {
  it('knows them by host, not by a look-alike', () => {
    expect(linkOnly('https://tabs.ultimate-guitar.com/tab/a')).toBe(true);
    expect(linkOnly('http://SONGSTERR.com./a/wsa/x')).toBe(true);
    expect(linkOnly('https://notsongsterr.com/x')).toBe(false);
    expect(linkOnly('https://example.com/ultimate-guitar.com')).toBe(false);
  });
  it('never asks for their pages', async () => {
    const seen: string[] = [];
    const f = (async (u: string) => (seen.push(String(u)), new Response('', { status: 500 }))) as unknown as typeof fetch;
    expect((await readPages(['https://www.songsterr.com/a/wsa/x-tab-s1'], { fetchImpl: f })).size).toBe(0);
    expect(await fetchPage('https://tabs.ultimate-guitar.com/tab/a')).toBeNull();
    expect(seen).toEqual([]);
  });
  it('keeps only the title and address of their search results', async () => {
    process.env.FREE_ROUTER_API_URL = 'https://router.test/v1';
    process.env.FREE_ROUTER_API_KEY = 'k';
    const hit = (url: string) => ({ title: 'T', url, highlights: ['Am F C G'], text: 'words', page: 'sheet' });
    const f = (async () => new Response(JSON.stringify({ data: [hit('https://tabs.ultimate-guitar.com/tab/a'), hit('https://e-chords.com/a')] }), { status: 200 })) as unknown as typeof fetch;
    const got = await webSearch('x chords', { fetchImpl: f });
    expect(got.ok && got.hits[0]).toEqual({ title: 'T', url: 'https://tabs.ultimate-guitar.com/tab/a' });
    expect(got.ok && got.hits[1].highlights).toEqual(['Am F C G']);
    delete process.env.FREE_ROUTER_API_URL;
    delete process.env.FREE_ROUTER_API_KEY;
  });
});

describe('looking a song up', () => {
  it('asks Songsterr for nothing and gives its search page as the link', async () => {
    const { buildTools } = await import('@/lib/agent/tools');
    const seen: string[] = [];
    vi.stubEnv('FREE_ROUTER_API_URL', 'https://router.test/v1');
    vi.stubEnv('FREE_ROUTER_API_KEY', 'k');
    vi.stubGlobal('fetch', async (u: string) => (seen.push(String(u)), new Response(JSON.stringify({ data: [] }), { status: 200 })));
    try {
      const ws = { instrument: 'guitar' as const, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const };
      const out = await (buildTools(ws) as any).find_song.execute({ title: 'Perfect', artist: 'Ed Sheeran' }, { toolCallId: 't', messages: [{ role: 'user', content: 'Teach me Perfect by Ed Sheeran' }] });
      expect(out.tabSearchLink).toBe('https://www.songsterr.com/?pattern=Ed%20Sheeran%20Perfect');
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.filter((u) => !u.startsWith('https://router.test/'))).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
});

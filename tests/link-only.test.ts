import { describe, expect, it } from 'vitest';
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

describe('when Songsterr declines', () => {
  it('asks once, does not ask again, and still gives a search link', async () => {
    const { findTabs, searchLink } = await import('@/lib/songs/tabpage');
    const seen: string[] = [];
    const f = (async (u: string) => (seen.push(String(u)), new Response('', { status: 403 }))) as unknown as typeof fetch;
    expect((await findTabs('Perfect', 'Ed Sheeran', { fetchImpl: f, fingerstyle: true })).tabs).toEqual([]);
    await findTabs('Another Song', undefined, { fetchImpl: f });
    expect(seen).toHaveLength(1);
    expect(searchLink('Perfect', 'Ed Sheeran').url).toBe('https://www.songsterr.com/?pattern=Ed%20Sheeran%20Perfect');
  });
});

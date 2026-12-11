import { describe, expect, it } from 'vitest';
import { readChordSheet } from '@/lib/songs/sheet';
import { ugScore, ugSearch, ugSheet, ugStore, ugText } from '@/lib/songs/ultimate';

const page = (data: unknown) => `<html><div class="js-store" data-content="${JSON.stringify({ store: { page: { data } } }).replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"></div></html>`;
const stub = (routes: Record<string, string>) =>
  (async (url: string) => {
    const hit = Object.entries(routes).find(([k]) => url.includes(k));
    return hit ? new Response(hit[1], { status: 200 }) : new Response('', { status: 404 });
  }) as unknown as typeof fetch;

describe('Ultimate Guitar pages', () => {
  it('reads the store a page carries', () => {
    expect(ugStore(page({ a: 'x & "y"' }))).toEqual({ store: { page: { data: { a: 'x & "y"' } } } });
    expect(ugStore('<html></html>')).toBeNull();
  });
  it('turns chord markup into a sheet the reader understands, without keeping words', () => {
    const text = ugText('[Verse]\n[tab][ch]G[/ch]      [ch]Em[/ch]\nSome words sung here[/tab]\n[ch]C[/ch] [ch]D[/ch]');
    const sheet = readChordSheet(text);
    expect(sheet.chords).toEqual(['G', 'Em', 'C', 'D']);
    expect(JSON.stringify(sheet)).not.toContain('words');
  });
  it('trusts many votes over a few high ones', () => {
    expect(ugScore({ rating: 4.8, votes: 30_000 })).toBeGreaterThan(ugScore({ rating: 5, votes: 8 }));
  });
  it('lists public versions of the song asked for, best rated first', async () => {
    const results = [
      { song_name: 'Riptide', artist_name: 'Vance Joy', type: 'Chords', rating: 4.8, votes: 63, version: 3, tab_url: 'https://tabs.ultimate-guitar.com/tab/vance-joy/riptide-chords-3', tab_access_type: 'public' },
      { song_name: 'Riptide', artist_name: 'Vance Joy', type: 'Chords', rating: 4.88, votes: 35359, version: 2, tab_url: 'https://tabs.ultimate-guitar.com/tab/vance-joy/riptide-chords-2', tab_access_type: 'public' },
      { song_name: 'Riptide', artist_name: 'Vance Joy', type: null, rating: 4.9, votes: 2000, tab_url: 'https://www.ultimate-guitar.com/pro/?x', marketing_type: 'TabPro' },
      { song_name: 'Riptide', artist_name: 'Someone Else', type: 'Chords', rating: 5, votes: 900, tab_url: 'https://tabs.ultimate-guitar.com/tab/x/riptide-chords-9', tab_access_type: 'public' },
      { song_name: 'Riptide Remix', artist_name: 'Vance Joy', type: 'Chords', rating: 5, votes: 900, tab_url: 'https://tabs.ultimate-guitar.com/tab/vance-joy/remix-9', tab_access_type: 'public' },
    ];
    const vs = await ugSearch('Riptide', 'Vance Joy', { fetchImpl: stub({ 'search.php': page({ results }) }) });
    expect(vs.map((v) => v.version)).toEqual([2, 3]);
  });
  it('finds a song even when its search mixes it up with others', async () => {
    const hcts = [{ song_name: 'Here Comes The Sun', artist_name: 'The Beatles', type: 'Chords', rating: 4.8, votes: 3000, tab_url: 'https://tabs.ultimate-guitar.com/tab/the-beatles/here-comes-the-sun-chords-1', tab_access_type: 'public' }];
    const other = [{ song_name: 'The Only Exception', artist_name: 'Paramore', type: 'Chords', rating: 4.9, votes: 13000, tab_url: 'https://tabs.ultimate-guitar.com/tab/paramore/the-only-exception-chords-1', tab_access_type: 'public' }];
    const asked: string[] = [];
    // UG's search reads "the" in "The Beatles" as words to match, and returns other songs; the title alone finds it.
    const f = (async (url: string) => {
      asked.push(decodeURIComponent(url.split('value=')[1] ?? ''));
      return new Response(page({ results: /beatles/i.test(url) ? other : hcts }), { status: 200 });
    }) as unknown as typeof fetch;
    const vs = await ugSearch('Here Comes the Sun', 'The Beatles', { fetchImpl: f });
    expect(vs.map((v) => v.song)).toEqual(['Here Comes The Sun']);
    expect(asked[0]).toBe('Here Comes the Sun Beatles');
    expect(asked).toHaveLength(2);
  });
  it('reads capo and key from the page, before the sheet', async () => {
    const data = { tab: { song_name: 'Creep', artist_name: 'Radiohead', rating: 4.87, votes: 45381, tonality_name: 'G' }, tab_view: { wiki_tab: { content: '[Intro]\n[ch]G[/ch] [ch]B[/ch] [ch]C[/ch] [ch]Cm[/ch]' }, meta: { capo: 2, tonality: 'G' } } };
    const s = await ugSheet('https://tabs.ultimate-guitar.com/tab/radiohead/creep-chords-4169', { fetchImpl: stub({ 'creep-chords': page(data) }) });
    expect(s).toMatchObject({ capo: 2, key: 'G', votes: 45381 });
    expect(readChordSheet(s!.text)).toMatchObject({ capo: 2, chords: ['G', 'B', 'C', 'Cm'] });
    expect(await ugSheet('https://example.com/tab/x')).toBeNull();
  });
});

describe('strumming from the sheet', () => {
  it('reads one bar of down, up and rest', async () => {
    const { ugStrums } = await import('@/lib/songs/ultimate');
    const bar = [1, 202, 1, 101, 202, 101, 1, 101].map((measure) => ({ measure }));
    expect(ugStrums([{ part: 'Verse', denuminator: 8, bpm: 92, is_triplet: 0, measures: bar }])).toEqual([{ part: 'Verse', perBeat: 2, pattern: 'D-DU-UDU', bpm: 92 }]);
  });
  it('leaves out a part with a code it does not know, or the wrong length', async () => {
    const { ugStrums } = await import('@/lib/songs/ultimate');
    expect(ugStrums([{ part: 'x', denuminator: 8, measures: [1, 3, 1, 101, 1, 101, 1, 101].map((measure) => ({ measure })) }])).toEqual([]);
    expect(ugStrums([{ part: 'x', denuminator: 8, measures: [1, 101, 1].map((measure) => ({ measure })) }])).toEqual([]);
  });
});

import { describe, expect, it } from 'vitest';
import { analyseTab, creditOf, namesSong, titleWords } from '@/lib/songs/tabqa';
import { findTabs, songsterrIds } from '@/lib/songs/tabpage';
import type { Tab, TabEvent } from '@/lib/music/tab';

describe('matching a tab-site entry to the song asked for', () => {
  it('keeps accents, numbers and other scripts as words', () => {
    expect(titleWords('Em Của Ngày Hôm Qua')).toEqual(['em', 'cua', 'ngay', 'hom', 'qua']);
    expect(titleWords('Gymnopédie No. 1')).toEqual(['gymnopedie', 'no', '1']);
    expect(titleWords('いつも何度でも')).toEqual(['いつも何度でも'.normalize('NFC')]);
  });
  it('rejects another song that shares a word', () => {
    expect(namesSong({ title: 'Midnight Rain', artist: 'Kotaro Oshio' }, ['The Rain'])).toBe(false);
    expect(namesSong({ title: 'Dead!', artist: 'My Chemical Romance' }, ['Romance'])).toBe(false);
    expect(namesSong({ title: 'Gymnopedie No. 3', artist: 'Erik Satie' }, ['Gymnopedie No. 1'])).toBe(false);
    expect(namesSong({ title: 'Perfect Strangers', artist: 'Deep Purple' }, ['Perfect'])).toBe(false);
  });
  it('accepts arrangements, film names, swapped fields and other names', () => {
    expect(namesSong({ title: 'Gymnopédie No. 1 (Classical guitar)', artist: 'Erik Satie' }, ['Gymnopedie No. 1'])).toBe(true);
    expect(namesSong({ title: "Howl's Moving Castle", artist: 'Merry Go Round of Life' }, ['Merry-Go-Round of Life'])).toBe(true);
    expect(namesSong({ title: 'Laputa Castle In The Sky - Carrying You Innocent', artist: 'Misc. Soundtrack' }, ['Carrying You'])).toBe(true);
    expect(namesSong({ title: 'Always With Me - Fingerstyle | いつも何度でも (Spirited Away)', artist: 'Youmi Kimura' }, ['いつも何度でも'])).toBe(true);
    expect(namesSong({ title: 'Spirited Away Ost - One Summer\'s Day', artist: 'Joe Hisaishi' }, ["One Summer's Day"], ['Spirited Away'])).toBe(true);
  });
});

describe('crediting a tab', () => {
  it('swaps a song name put in the artist field back', () => {
    expect(creditOf({ title: "Howl's Moving Castle", artist: 'Merry Go Round of Life' }, ['Merry-Go-Round of Life'])).toMatchObject({ title: 'Merry Go Round of Life', artist: "Howl's Moving Castle" });
    expect(creditOf({ title: 'JVKE Guitar cover', artist: 'Golden Hour' }, ['Golden Hour'], 'JVKE')).toMatchObject({ title: 'Golden Hour', artist: 'JVKE' });
  });
  it('finds the artist in the title when the field holds an uploader or "Unknown"', () => {
    expect(creditOf({ title: 'Hans Zimmer - Interstellar (Acoustic)', artist: 'Unknown' }, ['Interstellar'])).toMatchObject({ title: 'Interstellar', artist: 'Hans Zimmer' });
    expect(creditOf({ title: 'Eric Clapton - Tears In Heaven (Fingerstyle)', artist: 'Redtabber' }, ['Tears in Heaven'], 'Eric Clapton')).toMatchObject({ title: 'Tears In Heaven', artist: 'Eric Clapton', arranger: 'Redtabber' });
  });
  it('names the arranger of a cover', () => {
    expect(creditOf({ title: 'Dust In The Wind Fingerstyle (Kelly Valleau cover · E Standard)', artist: 'Kansas' }, ['Dust in the Wind']).arranger).toBe('Kelly Valleau');
  });
});

const ev = (bar: number, at: number, strings: number[], dur = 0.5): TabEvent => ({ bar, at, dur, notes: strings.map((string) => ({ string, fret: 2 })) as TabEvent['notes'] });
const tabOf = (events: TabEvent[], bars: number): Tab => ({ meter: [4, 4], bars, events, maxFret: 5 });

describe('what a loaded tab really is', () => {
  const bars = (n: number, make: (b: number) => TabEvent[]) => Array.from({ length: n }, (_, b) => make(b)).flat();
  it('tells fingerstyle (bass with melody) from a lead line and from strumming', () => {
    const finger = tabOf(bars(16, (b) => [ev(b, b * 4, [0, 5]), ev(b, b * 4 + 1, [3]), ev(b, b * 4 + 2, [1, 4]), ev(b, b * 4 + 3, [5])]), 16);
    expect(analyseTab(finger).texture).toBe('fingerstyle');
    const lead = tabOf(bars(16, (b) => [ev(b, b * 4, [4]), ev(b, b * 4 + 1, [5]), ev(b, b * 4 + 2, [4]), ev(b, b * 4 + 3, [3])]), 16);
    expect(analyseTab(lead).texture).toBe('melody');
    const strum = tabOf(bars(16, (b) => [ev(b, b * 4, [0, 1, 2, 3, 4, 5]), ev(b, b * 4 + 2, [0, 1, 2, 3, 4, 5])]), 16);
    expect(analyseTab(strum).texture).toBe('strummed');
  });
  it('counts a tremolo piece, bass and melody one note at a time, as fingerstyle', () => {
    const tremolo = tabOf(bars(16, (b) => [ev(b, b * 4, [0]), ev(b, b * 4 + 1, [5]), ev(b, b * 4 + 2, [5]), ev(b, b * 4 + 3, [5])]), 16);
    expect(analyseTab(tremolo).texture).toBe('fingerstyle');
  });
  it('flags a riff of a few bars as an excerpt', () => {
    expect(analyseTab(tabOf(bars(6, (b) => [ev(b, b * 4, [0, 5]), ev(b, b * 4 + 2, [4])]), 6)).excerpt).toBe(true);
  });
});

describe('deep tab search', () => {
  it('reads Songsterr guitar tab pages from web results, not drum, vocal or chord pages', () => {
    const ids = songsterrIds([
      { url: 'https://www.songsterr.com/a/wsa/youmi-kimura-always-with-me-fingerstyle-spirited-away-tab-s2201864', title: 'Always With Me - Fingerstyle Tab by Youmi Kimura | Songsterr Tabs with Rhythm' },
      { url: 'https://www.songsterr.com/a/wsa/spirited-away-itsumo-nando-demo-drum-tab-s3545098', title: 'Drum Tab' },
      { url: 'https://www.songsterr.com/a/wsa/kotaro-oshio-dreaming-tab-s385948t0', title: 'Dreaming Tab' },
      { url: 'https://evil.example/a/wsa/x-tab-s1', title: 'x' },
    ]);
    expect(ids.map((x) => x.id)).toEqual([2201864, 385948]);
    expect(ids[0].title).toBe('Always With Me - Fingerstyle');
  });

  it('finds a song Songsterr search misses through a web search of its pages, and the other title it goes by', async () => {
    const acoustic = { instrument: 'Acoustic Guitar (steel)', difficulty: 2, views: 1200, tuning: [64, 59, 55, 50, 45, 40] };
    const songs: Record<number, object> = {
      2201864: { songId: 2201864, artist: '木村 弓 | Youmi Kimura', title: 'Always With Me - Fingerstyle | いつも何度でも (Spirited Away)', tracks: [acoustic] },
      413800: { songId: 413800, artist: 'Joe Hisaishi', title: 'Always With Me', tracks: [{ ...acoustic, views: 40000 }] },
    };
    const f = (async (u: string) => {
      const url = String(u);
      const id = /\/api\/song\/(\d+)/.exec(url)?.[1];
      if (id) return new Response(JSON.stringify(songs[Number(id)] ?? {}), { status: songs[Number(id)] ? 200 : 404 });
      if (url.includes('/api/songs?pattern=Always')) return new Response(JSON.stringify([songs[413800]]), { status: 200 });
      if (url.includes('/api/songs')) return new Response('[]', { status: 200 });
      return new Response('', { status: 404 });
    }) as unknown as typeof fetch;
    const web = (async () => ({ ok: true, model: 'test', hits: [{ url: 'https://www.songsterr.com/a/wsa/youmi-kimura-always-with-me-fingerstyle-spirited-away-tab-s2201864', title: 'Always With Me - Fingerstyle | いつも何度でも Tab by Youmi Kimura' }] })) as any;
    const r = await findTabs('いつも何度でも', undefined, { fetchImpl: f, deep: true, fingerstyle: true, webSearchImpl: web, timeoutMs: 20_000 });
    expect(r.tabs.map((t) => t.url.match(/s(\d+)$/)![1]).sort()).toEqual(['2201864', '413800']);
    expect(r.aliases).toContain('Always With Me');
    expect(r.steps.join(' ')).toMatch(/web search of songsterr.com/);
  });
});

describe('the song asked for, not one with the same words', () => {
  it('keeps the small words of a one-word title', () => {
    expect(namesSong({ title: 'Rain', artist: 'The Beatles' }, ['The Rain'])).toBe(false);
    expect(namesSong({ title: 'The Rain (Fingerstyle)', artist: 'Kotaro Oshio' }, ['The Rain'])).toBe(true);
    expect(namesSong({ title: 'Blackbird', artist: 'The Beatles' }, ['Blackbird'])).toBe(true);
  });
  it('reads a quoted song name out of a long title', () => {
    expect(creditOf({ title: '"Una Mattina" Ludovico Einaudi "the untouchables" guitar arrangement', artist: 'Café del Mundo' }, ['Una Mattina']).title).toBe('Una Mattina');
  });
  it('drops every tab when none is by the artist the user named', async () => {
    const t = (id: number, artist: string, title: string) => ({ songId: id, artist, title, tracks: [{ instrument: 'Acoustic Guitar (steel)', views: 500, tuning: [64, 59, 55, 50, 45, 40] }] });
    const f = (async () => new Response(JSON.stringify([t(1, 'The Beatles', 'Rain'), t(2, 'Some Band', 'The Rain')]), { status: 200 })) as unknown as typeof fetch;
    const r = await findTabs('The Rain', 'Kotaro Oshio', { fetchImpl: f });
    expect(r.tabs).toEqual([]);
    expect(r.steps.join(' ')).toMatch(/other artists left out/);
  });
});

describe('credits for a known arranger', () => {
  it('names the arranger and drops the arrangement word from the title', () => {
    expect(creditOf({ title: 'Always with Me Fingerstyle', artist: 'Kenneth Acoustic' }, ['いつも何度でも', 'Always With Me'])).toEqual({ title: 'Always with Me', artist: '', arranger: 'Kenneth Acoustic' });
    expect(creditOf({ title: 'Always with Me Fingerstyle', artist: 'Kenneth Acoustic' }, ['Always With Me'], 'Spirited Away')).toEqual({ title: 'Always with Me', artist: 'Spirited Away', arranger: 'Kenneth Acoustic' });
  });
});

describe('a known arranger beside a film name', () => {
  it('credits the film and the arranger', () => {
    expect(creditOf({ title: "Merry Go Round of Life - Howl's Moving Castle", artist: 'Kenneth Acoustic' }, ['Merry-Go-Round of Life'])).toEqual({ title: 'Merry Go Round of Life', artist: "Howl's Moving Castle", arranger: 'Kenneth Acoustic' });
  });
});

describe('apostrophes', () => {
  it('match titles written with and without them', () => {
    expect(namesSong({ title: 'Knockin On Heavens Door' }, ["Knockin' on Heaven's Door"])).toBe(true);
    expect(namesSong({ title: "Don't Stop Believin'" }, ['Dont Stop Believin'])).toBe(true);
  });
});

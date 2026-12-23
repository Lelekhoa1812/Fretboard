import { describe, expect, it } from 'vitest';
import { creditOf, namesSong, titleWords } from '@/lib/songs/tabqa';
import { findTabs } from '@/lib/songs/tabpage';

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
    const f = (async () => new Response(JSON.stringify({ records: [t(1, 'The Beatles', 'Rain'), t(2, 'Some Band', 'The Rain')] }), { status: 200 })) as unknown as typeof fetch;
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

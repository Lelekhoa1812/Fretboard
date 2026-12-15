import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryPiece } from '@/lib/playground/library';

const search = vi.fn<(q: string, instrument: string) => Promise<{ pieces: LibraryPiece[]; more: boolean; loose?: boolean } | null>>();
// A search that fails is a plain function: Vitest 5 fails a test when a spy's promise rejects, even one the code catches.
let failing = false;
vi.mock('@/lib/playground/library-server', () => ({ searchLibrary: (q: string, i: string) => (failing ? Promise.reject(new Error('timeout')) : search(q, i)) }));

const { buildTools } = await import('@/lib/agent/tools');
const { cleanQuery, looseQuery, pairQueries } = await vi.importActual<typeof import('@/lib/playground/library-server')>('@/lib/playground/library-server');
const { asWrittenFor, libraryCredit, scoresFromLibrary, shortLicence, soundingOctave } = await import('@/lib/playground/library-client');
const { readMidi, writeMidi } = await import('@/lib/playground/midi');
const { arrangeFor } = await import('@/lib/playground/arrange');
const { readIncoming } = await import('@/lib/playground/score');
const { PIECES } = await import('@/lib/playground/pieces');

const wsFor = (instrument: string) => ({ instrument: instrument as never, tuning: 'standard', accidentals: 'flats' as const, view: 'chords' as const, practice: { level: 'beginner' as const } });
const exec = (t: any, input: any) => t.execute(input, { toolCallId: 't', messages: [] });
const piece = (id: number, instrument = 'Cello'): LibraryPiece => ({ id, title: `Piece ${id}`, composer: 'J. S. Bach (1685–1750)', instrument, licence: 'Public Domain', movements: false });

describe('find_piece searches the public-domain library', () => {
  beforeEach(() => {
    search.mockReset();
    failing = false;
  });

  it('searches for the user’s instrument and merges searches without repeats', async () => {
    search.mockImplementation(async (q) => ({ pieces: q === 'Bach minuet' ? [piece(1), piece(2), piece(3)] : [piece(2), piece(4)], more: false }));
    const r = await exec(buildTools(wsFor('cello')).find_piece, { searches: ['Bach minuet', 'Bach menuet'] });
    expect(search.mock.calls).toEqual([['Bach minuet', 'Cello'], ['Bach menuet', 'Cello']]);
    // One from each search in turn: both searches show near the top, piece 2 only once.
    expect(r.pieces.map((p: { id: number }) => p.id)).toEqual([1, 2, 4, 3]);
    expect(r).toMatchObject({ searched: true, writtenFor: 'Cello', widened: false, instrument: 'cello' });
    expect(r.note).toMatch(/Learn a piece/);
    expect(r.note).toMatch(/never write out its notes/);
    // A listed piece is in the library even when its title words differ: match by composer and number, never call it missing.
    expect(r.note).toMatch(/match by composer and number/);
    expect(r.note).toMatch(/never say a listed piece is missing/);
  });

  it('keeps at most eight pieces', async () => {
    search.mockResolvedValue({ pieces: Array.from({ length: 10 }, (_, i) => piece(i + 1)), more: true });
    const r = await exec(buildTools(wsFor('cello')).find_piece, { searches: ['Bach'] });
    expect(r.pieces).toHaveLength(8);
  });

  it('widens to any instrument when nothing is written for theirs, and says so', async () => {
    search.mockImplementation(async (_q, inst) => ({ pieces: inst === 'Viola' ? [] : [piece(7, 'Violin')], more: false }));
    const r = await exec(buildTools(wsFor('viola')).find_piece, { searches: ['Telemann'] });
    expect(search.mock.calls.map((c) => c[1])).toEqual(['Viola', '']);
    expect(r).toMatchObject({ searched: true, widened: true, writtenFor: 'any instrument' });
    expect(r.note).toMatch(/None is written for viola/);
  });

  it('searches every instrument when asked to', async () => {
    search.mockResolvedValue({ pieces: [piece(9, 'Piano')], more: false });
    await exec(buildTools(wsFor('guitar')).find_piece, { searches: ['Satie'], anyInstrument: true });
    expect(search.mock.calls).toEqual([['Satie', '']]);
  });

  it('says when nothing matched, and when the library cannot be reached', async () => {
    search.mockResolvedValue({ pieces: [], more: false });
    const none = await exec(buildTools(wsFor('piano')).find_piece, { searches: ['Yiruma River'] });
    expect(none).toMatchObject({ searched: true, pieces: [] });
    expect(none.note).toMatch(/does not have it/);
    expect(none.note).toMatch(/do not call the piece copyrighted or public domain/);

    search.mockResolvedValue(null);
    const down = await exec(buildTools(wsFor('piano')).find_piece, { searches: ['Chopin'] });
    expect(down).toMatchObject({ searched: false, pieces: [] });
  });

  it('treats a search that fails as no answer', async () => {
    failing = true;
    const thrown = await exec(buildTools(wsFor('piano')).find_piece, { searches: ['Chopin'] });
    expect(thrown.searched).toBe(false);
  });

  it('maps every instrument to a library name', async () => {
    search.mockResolvedValue({ pieces: [piece(1)], more: false });
    for (const [id, name] of [['piano', 'Piano'], ['guitar', 'Guitar'], ['ukulele', 'Guitar'], ['violin', 'Violin'], ['bass4', 'Double']]) {
      search.mockClear();
      await exec(buildTools(wsFor(id)).find_piece, { searches: ['x y'] });
      expect(search.mock.calls[0][1]).toBe(name);
    }
  });
});

describe('library searches and pieces', () => {
  it('folds accents, because the library matches plain letters', () => {
    expect(cleanQuery('  Für   Élise ')).toBe('Fur Elise');
    expect(cleanQuery('Straße <script>')).toBe('Strasse script');
    expect(cleanQuery('x'.repeat(80))).toHaveLength(60);
  });

  it('reads a piece’s MIDI into scores with its credit, movements in order', () => {
    const data = readFileSync('tests/fixtures/fur-elise-mutopia-931.mid').toString('base64');
    const one = scoresFromLibrary({ title: 'Für Elise', composer: 'L. V. Beethoven', licence: 'Public Domain', maintainer: 'Stelios Samelis', url: 'https://www.mutopiaproject.org/cgibin/piece-info.cgi?id=931', files: [{ name: 'fe.mid', data }] })!;
    expect(one.movements).toBeUndefined();
    expect(one.original.title).toBe('Für Elise');
    expect(one.original.info).toMatchObject({ composer: 'L. V. Beethoven', credit: 'Public domain, typeset by Stelios Samelis for the Mutopia Project' });
    expect(one.original.notes.length).toBeGreaterThan(500);

    const suite = scoresFromLibrary({ title: 'Suite', composer: 'Bach', licence: 'Creative Commons Attribution-ShareAlike 3.0', url: 'u', files: [{ name: 'a.mid', data }, { name: 'bad.mid', data: 'AAAA' }, { name: 'b.mid', data }] })!;
    expect(suite.movements?.map((m) => m.name)).toEqual(['Movement 1', 'Movement 3']);
    expect(suite.original.title).toBe('Suite, movement 1');
    expect(suite.original.info?.credit).toBe('Typeset by a volunteer for the Mutopia Project, Creative Commons Attribution-ShareAlike 3.0');

    expect(scoresFromLibrary({ title: 'x', composer: 'y', licence: 'Public Domain', url: 'u', files: [{ name: 'bad.mid', data: 'AAAA' }] })).toBeNull();
  });

  it('a piece the library lists for guitar stays a guitar piece, bass and melody', () => {
    const r = readMidi(readFileSync('tests/fixtures/fur-elise-mutopia-931.mid'), 'Für Elise');
    if ('error' in r) throw new Error(r.error);
    expect(r.score.tracks.every((t) => t.instrument === 'piano')).toBe(true);
    const g = asWrittenFor(r.score, 'Guitar');
    expect(g.tracks.map((t) => [t.instrument, t.voice])).toEqual(r.score.tracks.map(() => ['guitar', 'guitar-nylon']));
    // Written for the guitar, so the guitar part keeps bass and harmony, not only the tune. (This is a
    // piano piece, so a few notes a guitar cannot reach are still left to the app.)
    const onGuitar = (s: typeof r.score) => arrangeFor(s, 'guitar').score.notes.filter((n) => n.string !== undefined).length;
    expect(onGuitar(g)).toBeGreaterThan(onGuitar(r.score) * 1.3);
    expect(onGuitar(g) / r.score.notes.length).toBeGreaterThan(0.85);
    // Anything else is left as it is.
    expect(asWrittenFor(r.score, 'Piano')).toBe(r.score);
    expect(asWrittenFor(r.score, 'Voice, Piano')).toBe(r.score);
    expect(asWrittenFor(r.score, undefined)).toBe(r.score);
    const one = scoresFromLibrary({ title: 'x', composer: 'y', licence: 'Public Domain', url: 'u', files: [{ name: 'a.mid', data: readFileSync('tests/fixtures/fur-elise-mutopia-931.mid').toString('base64') }] }, 'Cello')!;
    expect(one.original.tracks.every((t) => t.instrument === 'cello')).toBe(true);
  });

  it('a guitar piece kept at written pitch sounds an octave lower, where a guitar plays it', () => {
    const at = (midis: number[]) => ({ ...PIECES[0].score, notes: midis.map((midi, i) => ({ midi, start: i, dur: 1, track: 0 })) });
    // Sor's Waltz in the library: G3 to B5, so its top is past the 12th fret.
    const high = at([55, 59, 62, 67, 71, 76, 79, 81, 83]);
    expect(soundingOctave(high).notes.map((n) => n.midi)).toEqual([43, 47, 50, 55, 59, 64, 67, 69, 71]);
    // Already at sounding pitch (down to the low E): left alone.
    const sounding = at([40, 45, 52, 57, 64, 69, 76]);
    expect(soundingOctave(sounding)).toBe(sounding);
  });

  it('a duet for two guitars gives each player a part to choose, placed on its own guitar', () => {
    const r = readMidi(readFileSync('tests/fixtures/fur-elise-mutopia-931.mid'), 'Duet');
    if ('error' in r) throw new Error(r.error);
    const duet = asWrittenFor(r.score, '2 Guitars');
    expect(duet.ensemble).toBe(true);
    expect(duet.tracks.map((t) => [t.name, t.instrument])).toEqual([['Guitar 1', 'guitar'], ['Guitar 2', 'guitar']]);
    const a = arrangeFor(duet, 'guitar');
    expect(a.learner).toEqual([0]);
    expect(a.parts).toEqual([0, 1]);
    // Each part is placed by itself: notes sounding together in the two parts may share a string.
    const onString = (track: number) => a.score.notes.filter((n) => n.track === track && n.string !== undefined).length;
    expect(onString(1)).toBeGreaterThan(0.9 * duet.notes.filter((n) => n.track === 1).length);
    // On piano both parts fit two hands: the piano player can take either or all.
    expect(arrangeFor(duet, 'piano').parts).toEqual([0, 1]);
    // One guitar's piece is not a duet; nor is a piano piece.
    expect(asWrittenFor(r.score, 'Guitar').ensemble).toBeUndefined();
    expect(arrangeFor(asWrittenFor(r.score, 'Guitar'), 'guitar').parts).toBeUndefined();
    expect(arrangeFor(r.score, 'piano').parts).toBeUndefined();
  });

  it('a MIDI file with two guitar tracks is read as two players', () => {
    const base = PIECES[0].score;
    const notes = base.notes.slice(0, 20);
    const two = { ...base, tracks: [0, 1].map((id) => ({ id, name: `Guitar ${id + 1}`, voice: 'guitar-nylon', instrument: 'guitar', tuning: 'standard' })), notes: notes.map((n, i) => ({ ...n, track: i % 2 })) };
    const r = readMidi(writeMidi(two), 'x');
    if ('error' in r) throw new Error(r.error);
    expect(r.score.ensemble).toBe(true);
    const one = readMidi(writeMidi({ ...two, tracks: [two.tracks[0]], notes: notes.map((n) => ({ ...n, track: 0 })) }), 'x');
    if ('error' in one) throw new Error(one.error);
    expect(one.score.ensemble).toBeUndefined();
  });

  it('drops the colon LilyPond puts after a staff name', () => {
    const score = { ...PIECES[0].score, tracks: [{ ...PIECES[0].score.tracks[0], name: 'guitar:' }], notes: PIECES[0].score.notes.filter((n) => n.track === PIECES[0].score.tracks[0].id).map((n) => ({ ...n, track: PIECES[0].score.tracks[0].id })) };
    const r = readMidi(writeMidi(score), 'x');
    if ('error' in r) throw new Error(r.error);
    expect(r.score.tracks[0].name).toBe('guitar');
  });

  it('names licences briefly in a list', () => {
    expect(shortLicence('Public Domain')).toBe('Public domain');
    expect(shortLicence('Creative Commons Attribution-ShareAlike 3.0')).toBe('CC BY-SA 3.0');
    expect(shortLicence('Creative Commons Attribution 4.0')).toBe('CC BY 4.0');
    expect(libraryCredit('Creative Commons Attribution 4.0', 'A. Person')).toBe('Typeset by A. Person for the Mutopia Project, Creative Commons Attribution 4.0');
  });

  it('a piece sent to the Playground keeps its movements', () => {
    const [a, b] = [PIECES[0].score, PIECES[1].score];
    const got = readIncoming({ score: a, instrument: 'cello', movements: [{ name: 'I', score: a }, { name: 'II', score: b }, { name: 'bad', score: { title: 'x' } }] });
    expect(got?.movements?.map((m) => m.name)).toEqual(['I', 'II']);
    // A single movement is just the piece.
    expect(readIncoming({ score: a, movements: [{ name: 'I', score: a }] })).toEqual({ score: a, instrument: undefined });
  });
});

describe('a library search without filler words', () => {
  it('drops words a title does not contain, so "Caprice No. 24" searches as "Caprice 24"', () => {
    expect(looseQuery(cleanQuery('Paganini Caprice No. 24'))).toBe('Paganini Caprice 24');
    expect(looseQuery(cleanQuery('Paganini Caprice No. 24 Op. 1'))).toBe('Paganini Caprice 24 Op. 1');
    expect(looseQuery('Bach the Art of Fugue')).toBe('Bach Art Fugue');
  });
  it('keeps a search that would be left with fewer than two words', () => {
    expect(looseQuery('No. 24')).toBe('No. 24');
    expect(looseQuery('Bach')).toBe('Bach');
  });
});

describe('a piece find_piece lists is not written again', () => {
  it('refuses a melody for the composer of a listed piece, with or without notes', async () => {
    search.mockReset();
    search.mockResolvedValue({ pieces: [piece(1)], more: false });
    const tools = buildTools(wsFor('violin'));
    await exec(tools.find_piece, { searches: ['Bach suite'] });
    const out = await exec(tools.show_tab, { title: 'Prelude', composer: 'J. S. Bach', kind: 'melody', source: 'public-domain', composerDied: 1750, level: 'beginner', notes: 'C4:1 D4:1' });
    expect(out.error).toMatch(/already lists "Piece 1" in the library/);
    expect(out.error).toMatch(/Do not write its notes/);
  });
});

describe('a library search that matches no title falls back to the composer and one word', () => {
  it('pairs the first word with each other word, longest first, without instrument or number words', () => {
    expect(pairQueries('Bach Chaconne Partita No 2')).toEqual(['Bach Chaconne', 'Bach Partita']);
    expect(pairQueries('Bach violin Chaconne')).toEqual(['Bach Chaconne']);
    expect(pairQueries('Bach')).toEqual([]);
  });
  it('tells the coach the pieces came from a looser search', async () => {
    search.mockReset();
    search.mockResolvedValue({ pieces: [piece(1426)], more: false, loose: true });
    const r = await exec(buildTools(wsFor('violin')).find_piece, { searches: ['Bach Chaconne Partita No 2'] });
    expect(r.looser).toBe(true);
    expect(r.note).toMatch(/came from a looser search/);
  });
});

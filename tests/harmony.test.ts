import { describe, expect, it } from 'vitest';
import { keyOfChords, keyOfNotes, keysMatch, sameHarmony } from '@/lib/songs/harmony';

describe('two sheets of one song', () => {
  it('agree as written, ignoring sevenths', () => {
    expect(sameHarmony(['G', 'D', 'Em7', 'C'], ['G', 'D', 'Em', 'Cadd9'])).toMatchObject({ agree: true, shift: 0 });
  });
  it('agree when one is written with a capo', () => {
    // Capo 2 shapes G D Em C sound as A E F#m D.
    expect(sameHarmony(['G', 'D', 'Em', 'C'], ['A', 'E', 'F#m', 'D'])).toMatchObject({ agree: true, shift: 2 });
  });
  it('do not agree when the chords are another song', () => {
    expect(sameHarmony(['G', 'D', 'Em', 'C'], ['F#m7b5', 'B7', 'Em', 'A7', 'Dmaj7']).agree).toBe(false);
  });
});

describe('the key of a chord sheet', () => {
  it('reads major and minor from the tonic chord the song leans on', () => {
    expect(keyOfChords(['G', 'D', 'Em', 'C', 'G'])).toMatchObject({ label: 'G major', fit: 1 });
    expect(keyOfChords(['Am', 'F', 'C', 'G', 'Am'])).toMatchObject({ label: 'A minor', fit: 1 });
  });
  it('accepts the major V of a minor key', () => {
    expect(keyOfChords(['Am', 'Dm', 'E7', 'Am'])).toMatchObject({ label: 'A minor', fit: 1 });
  });
  it('shows a low fit for chords that belong to no one key', () => {
    expect(keyOfChords(['C', 'F#', 'Bb', 'E', 'Ab'])!.fit).toBeLessThan(0.6);
  });
});

describe('the key of a tab, from its notes', () => {
  const scale = (root: number, steps: number[]) => steps.map((s) => ({ midi: 60 + root + s, beats: 1 }));
  it('finds the key a melody and bass are in', () => {
    const cMajor = [...scale(0, [0, 4, 7, 0, 2, 4, 5, 7, 9, 11, 0, 7, 4, 0, 5, 9, 7, 2, 11, 0])];
    expect(keyOfNotes(cMajor)).toMatchObject({ label: 'C major' });
    const eMinor = [...scale(4, [0, 3, 7, 0, 2, 3, 5, 7, 8, 10, 0, 7, 3, 0, 5, 8, 7, 2, 10, 0])];
    expect(keysMatch(keyOfNotes(eMinor)!, { tonic: 4, mode: 'minor' })).not.toBeNull();
  });
  it('treats relative keys as matching', () => {
    expect(keysMatch({ tonic: 0, mode: 'major' }, { tonic: 9, mode: 'minor' })).toBe('relative');
    expect(keysMatch({ tonic: 0, mode: 'major' }, { tonic: 2, mode: 'major' })).toBeNull();
  });
});

describe('the key a song sounds in', () => {
  it('works it out from the shapes and the capo, whichever way the sheet named it', async () => {
    const { soundingKey } = await import('@/lib/songs/harmony');
    // Wonderwall: shapes in E minor, capo 2, sheet says "Em".
    expect(soundingKey(['Em7', 'G', 'Dsus4', 'A7sus4', 'Em7', 'G', 'Dsus4', 'A7sus4'], 2, 'Em')).toBe('F#m');
    // Perfect: shapes in G, capo 1, sheet says "Ab".
    expect(soundingKey(['G', 'Em', 'C', 'D', 'G'], 1, 'Ab')).toBe('Ab');
    // No capo: the sheet's own key stands.
    expect(soundingKey(['C', 'G', 'Am', 'F'], undefined, 'C')).toBe('C');
  });

  it('is not pulled to another key by a major chord borrowed from outside it', async () => {
    const { soundingKey, keyOfChords } = await import('@/lib/songs/harmony');
    // The whole Wonderwall sheet: the loop, a pre-chorus with D and A, and four E chords. E major is the V of
    // A minor, but with no A minor in the song it is a borrowed chord, not a reason to read the shapes as C major.
    const n = (c: string, k: number) => Array<string>(k).fill(c);
    const sheet = [...n('Em7', 24), ...n('G', 17), ...n('Dsus4', 12), ...n('A7sus4', 9), ...n('Cadd9', 12), ...n('Dsus4/F#', 2), ...n('D', 2), ...n('E', 4), 'A'];
    expect(keyOfChords(sheet)!.label).toBe('E minor');
    expect(soundingKey(sheet, 2, 'D')).toBe('F#m');
    // A real minor song still takes its major V.
    expect(keyOfChords(['Am', 'Dm', 'E7', 'Am', 'F', 'E'])!.label).toBe('A minor');
  });

  it('tells a key from its relative minor by the cadences, then by the chord the song starts on', async () => {
    const { soundingKey, keyOfChords } = await import('@/lib/songs/harmony');
    // Hotel California's sheet (capo 2): more C than Am, but every loop resolves E7 to Am, the V to i of A minor.
    const verse = ['Am', 'E7', 'G', 'D', 'F', 'C', 'Dm', 'E7'];
    const chorus = ['F', 'C', 'E7', 'Am', 'F', 'C', 'Dm', 'E7'];
    const hotel = [...Array(4).fill(verse).flat(), ...chorus, ...Array(3).fill(verse).flat(), ...chorus, ...chorus];
    expect(keyOfChords(hotel)!.label).toBe('A minor');
    expect(soundingKey(hotel, 2, 'Bm')).toBe('Bm');
    // As many Am as C, the first and last chords even: a tie goes to the chord the song starts on.
    expect(keyOfChords(['Am', 'F', 'C', 'G', 'Am', 'F', 'C'])!.label).toBe('A minor');
    // Hallelujah: slightly more Am than C, and an E7 to Am in every verse, but it resolves G to C as often
    // and starts and ends on C: major.
    const hallelujah = Array.from({ length: 5 }, () => ['C', 'Am', 'C', 'Am', 'F', 'G', 'C', 'G', 'C', 'F', 'G', 'Am', 'F', 'G', 'E7', 'Am', 'F', 'Am', 'F', 'C', 'G', 'C', 'Am']).flat();
    expect(keyOfChords([...hallelujah, 'Am', 'F', 'G', 'C'])!.label).toBe('C major');
    // A major song with a borrowed chord on its third degree stays major (Yesterday: F, with A7 and Dm).
    expect(keyOfChords(['F', 'Em7', 'A7', 'Dm', 'Bb', 'C7', 'F', 'F', 'Em7', 'A7', 'Dm', 'Bb', 'C7', 'F'])!.label).toBe('F major');
  });
});

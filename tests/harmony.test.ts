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
});

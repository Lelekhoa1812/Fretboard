import { describe, expect, it } from 'vitest';
import { customTuningId, getTuning, INSTRUMENTS, isTuning, openTuning, splitTuning, withCapo } from '@/lib/theory/instruments';
import { parseChordSymbol } from '@/lib/theory/chords';
import { findVoicings } from '@/lib/theory/voicings';

const std = [40, 45, 50, 55, 59, 64];
describe('capo and custom tunings', () => {
  it('raises every string by the capo and can be taken off again', () => {
    expect(getTuning('guitar', 'standard@3')).toMatchObject({ capo: 3, strings: std.map((m) => m + 3) });
    expect(openTuning('guitar', 'standard@3').strings).toEqual(std);
    expect(withCapo('dropD', 2)).toBe('dropD@2');
    expect(withCapo('dropD@2', 0)).toBe('dropD');
    expect(splitTuning(withCapo('standard', 99)).capo).toBe(9);
  });

  it('gives a capo to fretted instruments only', () => {
    for (const i of INSTRUMENTS) expect(isTuning(i.id, `${i.tunings[0].id}@2`), i.id).toBe(i.family === 'fretted');
    expect(getTuning('violin', 'standard@2')).toEqual(getTuning('violin', 'standard'));
  });

  it('rebuilds a custom tuning from its id, and refuses one the strings could not reach', () => {
    const id = customTuningId('guitar', [38, 45, 50, 54, 57, 62])!;
    expect(getTuning('guitar', id)).toMatchObject({ name: 'My tuning (D A D F♯ A D)', strings: [38, 45, 50, 54, 57, 62] });
    expect(getTuning('guitar', `${id}@2`).strings[0]).toBe(40);
    expect(customTuningId('guitar', [38, 45, 50])).toBeNull();
    expect(customTuningId('guitar', [10, 45, 50, 55, 59, 64])).toBeNull();
    for (const bad of ['custom:', 'custom:1-2', 'custom:NaN', 'nope', 'custom:40-45-50-55-59-64-1', 'standard@@2']) {
      expect(isTuning('guitar', bad), bad).toBe(false);
      expect(getTuning('guitar', bad).strings).toEqual(std);
    }
  });

  it('offers the familiar open shape behind a capo: D with a capo at 2 is the C shape', () => {
    const v = findVoicings(parseChordSymbol('D')!, getTuning('guitar', 'standard@2'), { maxFret: 12, limit: 6 })[0];
    expect(v.frets).toEqual([null, 3, 2, 0, 1, 0]);
    expect(v.fingers).toEqual([null, 3, 2, 0, 1, 0]);
    const uke = findVoicings(parseChordSymbol('D')!, getTuning('ukulele', 'standard@2'), { maxFret: 12, limit: 6 })[0];
    expect(uke.frets).toEqual([0, 0, 0, 3]);
  });
});

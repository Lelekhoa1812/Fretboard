import { describe, expect, it } from 'vitest';
import { credit, loadResults, newPass, result, saveResult, tellable, timingText, WINDOW } from '@/lib/playground/playalong';
import type { PNote } from '@/lib/playground/score';

const note = (midi: number, start: number, track = 0): PNote => ({ midi, start, dur: 1, track }) as PNote;
const notes = [note(60, 0), note(62, 1), note(64, 2), note(65, 3), note(60, 4), note(62, 5)];

describe('scoring play along', () => {
  it('credits the nearest unheard note of the pitch, once, within the window', () => {
    const p = newPass();
    expect(credit(p, notes, 60, 0.2, 0.5, WINDOW.mic)).toBe(true);
    expect(credit(p, notes, 60, 0.2, 0.5, WINDOW.mic)).toBe(false);
    expect(credit(p, notes, 62, 2.5, 0.5, WINDOW.mic)).toBe(false);
    expect(credit(p, notes, 61, 1, 0.5, WINDOW.mic)).toBe(false);
    expect(p.hits.get(notes[0])).toBeCloseTo(0.1);
  });
  it('takes a microphone reading an octave out, but the written octave first', () => {
    const p = newPass();
    expect(credit(p, notes, 72, 0, 0.5, WINDOW.mic)).toBe(false);
    expect(credit(p, notes, 72, 0, 0.5, WINDOW.mic, true)).toBe(true);
    const two = [note(48, 0), note(60, 0.2)];
    credit(p, two, 60, 0, 0.5, WINDOW.mic, true);
    expect(p.hits.has(two[1])).toBe(true);
  });
  it('sums up: heard, timing and the bars to work on', () => {
    const p = newPass();
    for (const n of notes.slice(0, 4)) credit(p, notes, n.midi, n.start + 0.5, 0.5, WINDOW.mic);
    expect(result(p, notes, 4)).toEqual({ hit: 4, total: 6, offsetMs: 250, weak: [1] });
    expect(timingText(250)).toBe('About 250 ms late.');
    expect(timingText(-200)).toBe('About 200 ms early.');
    expect(timingText(100)).toBe('On time.');
    expect(timingText(null)).toBe('');
  });
  it('leaves out notes the app is sounding itself at that moment', () => {
    expect(tellable(notes.slice(0, 2), [note(60, 0, 1), note(62, 3, 1)])).toEqual([notes[1]]);
  });
  it('keeps the last pass and the best, and ignores damaged records', () => {
    const data = new Map<string, string>([['fretboard.playalong.v1', '{"x":null,"y":{"at":"a"}}']]);
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    saveResult(store, 'Scale', { hit: 9, total: 10, offsetMs: null, weak: [] }, 1);
    const after = saveResult(store, 'Scale', { hit: 5, total: 10, offsetMs: null, weak: [] }, 2);
    expect(after).toEqual({ at: 2, hit: 5, total: 10, best: 0.9 });
    expect(Object.keys(loadResults(store))).toEqual(['Scale']);
  });
});

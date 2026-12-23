import { describe, expect, it } from 'vitest';
import { cleanMastery } from '@/lib/progress/mastery';
import { cleanProgress } from '@/lib/progress/store';
import { cleanSaved } from '@/components/state';

// Each of these, restored from a damaged backup, stopped the whole app from opening.
describe('damaged saved practice data', () => {
  it('keeps only what the screens can read', () => {
    const got = cleanProgress({ level: 'zz', events: [null, { type: 'play', t: 1 }, {}], minutes: null, plan: {}, done: null });
    expect(got).toEqual({ version: 1, level: null, events: [{ type: 'play', t: 1 }], minutes: {}, plan: null });
    expect(cleanProgress({ plan: { title: 'P', days: null }, minutes: { a: 'y', b: 2 } })).toMatchObject({ plan: null, minutes: { b: 2 } });
    expect(cleanProgress(null).events).toEqual([]);
  });
  it('keeps a sound plan, and drops only its damaged items', () => {
    const plan = { title: 'Week', done: null, days: [null, { label: 'Mon', focus: 'Scales', items: [{ title: 'C', minutes: 5 }, null] }] };
    expect(cleanProgress({ plan }).plan).toEqual({ title: 'Week', done: {}, days: [{ label: 'Mon', focus: 'Scales', items: [{ title: 'C', minutes: 5 }] }] });
  });
  it('drops damaged skills and keeps whole ones', () => {
    const ok = { label: 'C', seen: 1, right: 1, streak: 1, lastAt: 1, dueAt: 2 };
    expect(cleanMastery({ skills: { x: null, y: { label: 'y' }, z: ok } }).skills).toEqual({ z: ok });
    expect(cleanMastery({ skills: [null] }).skills).toEqual({});
    expect(cleanMastery(5).skills).toEqual({});
  });
});

describe('a damaged saved workspace', () => {
  it('leaves out every setting that is not sound', () => {
    const got = cleanSaved({ instrument: 'banjo', tuning: 'openG', notePcs: null, view: 'zz', rootPc: 99, progression: { title: 'x' }, a4: 9000, labels: 'notes' });
    expect(got).toEqual({ labels: 'notes' });
  });
  it('keeps a sound one whole', () => {
    const saved = { instrument: 'violin', tuning: 'standard', view: 'notes', notePcs: [0, 7], progression: { title: 'P', bpm: 80, beatsPerChord: 4, chords: ['C'] }, frets: 15, a4: 442 };
    expect(cleanSaved(saved)).toEqual(saved);
  });
});

import { describe, expect, it } from 'vitest';
import { fingerstyle, melodyTab, pitchToMidi, placeLine, tabText, type Tab } from '@/lib/music/tab';
import { getTuning } from '@/lib/theory/instruments';

const g = getTuning('guitar', 'standard');
const NAMES = ['E', 'A', 'D', 'G', 'B', 'e'];

describe('pitches', () => {
  it('reads scientific pitch', () => {
    expect(pitchToMidi('C4')).toBe(60);
    expect(pitchToMidi('E2')).toBe(40);
    expect(pitchToMidi('F#3')).toBe(54);
    expect(pitchToMidi('Bb5')).toBe(82);
    expect(pitchToMidi('B#3')).toBe(60);
    expect(pitchToMidi('H4')).toBeNull();
  });
});

describe('placing a melody', () => {
  it('keeps a scale in one hand position', () => {
    const c = [60, 62, 64, 65, 67, 69, 71, 72];
    const p = placeLine(c, g);
    const fretted = p.filter((x) => x!.fret > 0).map((x) => x!.fret);
    expect(Math.max(...fretted) - Math.min(...fretted)).toBeLessThanOrEqual(3);
    p.forEach((x, i) => expect(g.strings[x!.string] + x!.fret).toBe(c[i]));
  });
});

describe('fingerstyle', () => {
  it('builds p-i-m-a from the standard C shape', () => {
    const t = fingerstyle([{ chord: 'C' }], 'pima-arpeggio', g);
    expect(t.events).toHaveLength(8);
    expect(t.events.slice(0, 4).map((e) => e.notes[0].midi)).toEqual([48, 55, 60, 64]); // C3 G3 C4 E4
    expect(t.events[0].notes[0]).toMatchObject({ string: 1, fret: 3, finger: 'p' });
  });
  it('alternates the bass in Travis picking and pinches beat 1', () => {
    const t = fingerstyle([{ chord: 'G' }], 'travis', g);
    expect(t.events[0].notes.map((n) => n.finger)).toEqual(['p', 'a']);
    expect(t.events[0].notes[0].string).not.toBe(t.events[2].notes[0].string);
  });
  it('fills 3/4 bars for a waltz', () => {
    const t = fingerstyle([{ chord: 'Am' }, { chord: 'E' }], 'waltz-arpeggio', g, [3, 4]);
    expect(t.bars).toBe(2);
    expect(t.events.filter((e) => e.bar === 1)[0].notes[0].midi).toBe(40); // E2 bass
  });
});

describe('chord melody (public-domain tune)', () => {
  // Ode to Joy, first phrase.
  const ode = ['E4', 'E4', 'F4', 'G4', 'G4', 'F4', 'E4', 'D4', 'C4', 'C4', 'D4', 'E4', 'E4', 'D4', 'D4'].map((p, i) => ({ pitch: p, beats: i === 12 ? 1.5 : i === 13 ? 0.5 : i === 14 ? 2 : 1 }));
  it('puts the bass on beat 1 under the melody, on a lower string', () => {
    const t = melodyTab(ode, g, { chords: [{ chord: 'C' }, { chord: 'G' }, { chord: 'C' }, { chord: 'G' }] }) as Tab;
    expect('error' in t).toBe(false);
    const first = t.events[0];
    expect(first.notes).toHaveLength(2);
    expect(first.notes[0].midi % 12).toBe(0); // C bass
    expect(first.notes[0].string).toBeLessThan(first.notes[1].string);
    expect(t.bars).toBe(4);
    const txt = tabText(t, g, NAMES);
    expect(txt.split('\n')).toHaveLength(6);
    expect(txt.startsWith('e')).toBe(true);
  });
  it('moves a line written an octave too low into range, and says so', () => {
    const t = melodyTab(['C2', 'D2', 'E2', 'F2'].map((p) => ({ pitch: p, beats: 1 })), g) as Tab;
    expect('error' in t).toBe(false);
    expect(t.events.map((e) => e.notes[0].midi)).toEqual([48, 50, 52, 53]);
    expect(t.moved).toMatch(/up 1 octave/);
  });
  it('rejects a line scattered across octaves', () => {
    expect(melodyTab(['C0', 'C8', 'C0', 'C8'].map((p) => ({ pitch: p, beats: 1 })), g)).toMatchObject({ error: expect.stringMatching(/one octave/) });
  });
});

describe('pasted tab', () => {
  it('reads two bars of ASCII tab, high string first', async () => {
    const { readAsciiTab } = await import('@/lib/music/tab');
    const tab = `e|-------0-------|-------3-------|
B|-----1---1-----|-----0---0-----|
G|---0-------0---|---0-------0---|
D|-2-------------|---------------|
A|---------------|---------------|
E|---------------|-3-------------|`;
    const t = readAsciiTab(tab, g) as Tab;
    expect('error' in t).toBe(false);
    expect(t.bars).toBe(2);
    expect(t.events[0].notes[0]).toMatchObject({ string: 2, fret: 2, midi: 52 });
    expect(t.events.find((e) => e.bar === 1)!.notes[0]).toMatchObject({ string: 0, fret: 3 });
    expect(t.events.filter((e) => e.bar === 0)).toHaveLength(6);
  });
  it('explains what it needs when there is no tab', async () => {
    const { readAsciiTab } = await import('@/lib/music/tab');
    expect(readAsciiTab('just some words', g)).toMatchObject({ error: expect.stringMatching(/paste 6 lines/) });
  });
});

describe('compact notes', () => {
  it('reads pitch:beats tokens with rests and fractions', async () => {
    const { readNotes } = await import('@/lib/music/tab');
    expect(readNotes('Bb4:1 G5:3 F5:.5 r:1 Eb5 C#4:1/2')).toEqual([
      { pitch: 'Bb4', beats: 1 }, { pitch: 'G5', beats: 3 }, { pitch: 'F5', beats: 0.5 }, { pitch: 'rest', beats: 1 }, { pitch: 'Eb5', beats: 1 }, { pitch: 'C#4', beats: 0.5 },
    ]);
    expect(readNotes('Bb4:1 banana')).toMatchObject({ error: expect.stringMatching(/banana/) });
  });
});

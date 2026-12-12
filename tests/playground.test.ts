import { describe, expect, it } from 'vitest';
import { barBeats, chordPlaces, isScore, noteText, quantise, readNoteText, readTabText, scoreEnd, soundingAt, tabOf } from '@/lib/playground/score';
import { PIECES } from '@/lib/playground/pieces';
import { getTuning } from '@/lib/theory/instruments';
import { nearestSample, VOICE_BY_ID, voiceRange } from '@/lib/audio/voices';
import { pianoChord, keyboardLayout } from '@/lib/theory/piano';

describe('playground notes', () => {
  it('reads notes, chords, rests and lengths that carry over', () => {
    const r = readNoteText('C4 D4:0.5 E4 r:1 [C4 E4 G4]:2 | A#3');
    if ('error' in r) throw new Error(r.error);
    expect(r.notes.map((n) => [n.midi, n.start, n.dur])).toEqual([
      [60, 0, 1],
      [62, 1, 0.5],
      [64, 1.5, 0.5],
      [60, 3, 2],
      [64, 3, 2],
      [67, 3, 2],
      [58, 5, 2],
    ]);
    expect(r.beats).toBe(7);
  });

  it('says which token it could not read', () => {
    expect(readNoteText('C4 H4 D4:0')).toEqual({ error: expect.stringMatching(/"H4", "D4:0"/) });
  });

  it('writes notes back as text that reads the same', () => {
    const r = readNoteText('C4 D4:0.5 E4 r:1 C4+E4+G4:2 F4:1 F4 F4');
    if ('error' in r) throw new Error(r.error);
    const again = readNoteText(noteText(r.notes));
    if ('error' in again) throw new Error(again.error);
    expect(again.notes).toEqual(r.notes);
    expect(noteText(r.notes)).toContain('|');
  });

  it('reads a pasted tab with its strings and frets', () => {
    const tab = ['e|-----0-|', 'B|---1---|', 'G|-0-----|', 'D|-------|', 'A|-3-----|', 'E|-------|'].join('\n');
    const r = readTabText(tab, getTuning('guitar', 'standard'));
    if ('error' in r) throw new Error(r.error);
    expect(r.notes.map((n) => n.midi).sort()).toEqual([48, 55, 60, 64]);
    expect(r.notes.find((n) => n.midi === 48)).toMatchObject({ string: 1, fret: 3 });
  });

  it('writes recorded notes as tab, a chord on separate strings', () => {
    const r = readNoteText('C3+E3+G3+C4:2 E4:1 G4:1');
    if ('error' in r) throw new Error(r.error);
    const tab = tabOf(r.notes, 'guitar', 'standard');
    const rows = tab.split('\n');
    expect(rows).toHaveLength(6);
    expect(rows[0].startsWith('e')).toBe(true);
    // Every note made it onto the tab: four chord notes and two melody notes.
    expect(tab.match(/\d+/g)!.length).toBe(6);
    const places = chordPlaces([48, 52, 55, 60], getTuning('guitar', 'standard'));
    expect(new Set(places.map((p) => p!.string)).size).toBe(4);
  });

  it('places a violin line on its four strings', () => {
    const r = readNoteText('G3 A3 B3 C4 D4 E4 F#4 G4');
    if ('error' in r) throw new Error(r.error);
    const tab = tabOf(r.notes, 'violin', 'standard');
    expect(tab.split('\n')).toHaveLength(4);
  });

  it('quantises to sixteenths and keeps notes at least one step long', () => {
    expect(quantise([{ midi: 60, start: 0.13, dur: 0.05, track: 0 }])).toEqual([{ midi: 60, start: 0.25, dur: 0.25, track: 0 }]);
  });

  it('knows which notes sound at a beat', () => {
    const r = readNoteText('C4 D4 E4');
    if ('error' in r) throw new Error(r.error);
    expect(soundingAt(r.notes, 1.5).map((n) => n.midi)).toEqual([62]);
  });

  it('rejects a stored score that is not one', () => {
    expect(isScore({ title: 'x', bpm: 90, meter: [4, 4], tracks: [], notes: [] })).toBe(false);
    expect(isScore(PIECES[0].score)).toBe(true);
  });
});

describe('starter pieces', () => {
  it.each(PIECES.map((p) => [p.id, p] as const))('%s: both hands last the same whole bars, on the keyboard', (_, p) => {
    const ends = p.score.tracks.map((t) => Math.max(...p.score.notes.filter((n) => n.track === t.id).map((n) => n.start + n.dur)));
    expect(new Set(ends).size).toBe(1);
    // Für Elise starts on a pickup of two sixteenths.
    const pickup = p.id === 'fur-elise' ? 0.5 : 0;
    expect(((scoreEnd(p.score) - pickup) / barBeats(p.score.meter)) % 1).toBe(0);
    for (const n of p.score.notes) expect(n.midi).toBeGreaterThanOrEqual(21);
  });

  it('Für Elise opens E D♯ E D♯ E B D C A', () => {
    const rh = PIECES.find((p) => p.id === 'fur-elise')!.score.notes.filter((n) => n.track === 0).slice(0, 9);
    expect(rh.map((n) => n.midi)).toEqual([76, 75, 76, 75, 76, 71, 74, 72, 69]);
  });
});

describe('voices and keys', () => {
  it('plays a viola note from the nearest violin or cello recording', () => {
    const viola = VOICE_BY_ID.get('viola')!;
    expect(nearestSample(viola, 48)).toEqual({ folder: 'cello', note: 49 });
    expect(nearestSample(viola, 69)).toMatchObject({ folder: 'violin' });
    expect(voiceRange(VOICE_BY_ID.get('pluck')!)).toBeNull();
  });

  it('stacks piano chords closely around middle C', () => {
    expect(pianoChord([0, 4, 7], 0)).toEqual([60, 64, 67]);
    expect(pianoChord([0, 4, 7], 0, 1)).toEqual([64, 67, 72]);
    expect(pianoChord([7, 11, 2], 7)).toEqual([55, 59, 62]);
  });

  it('lays out two black keys then three per octave', () => {
    const black = keyboardLayout(60, 71).filter((k) => k.black).map((k) => k.midi);
    expect(black).toEqual([61, 63, 66, 68, 70]);
  });
});

import { readNoteText, type Score } from './score';
import { INSTRUMENT_BY_ID, getTuning } from '../theory/instruments';
import { partRange } from '../music/parts';

/**
 * Starter pieces for the Playground and the falling-notes lessons. All are public domain
 * (Beethoven, traditional tunes) or plain exercises, written out by hand; the arrangements for
 * the left hand are simple accompaniments, not the composers' own.
 */
interface PieceDef {
  id: string;
  title: string;
  by: string;
  level: 'Beginner' | 'Intermediate';
  bpm: number;
  meter: [number, number];
  parts: { name: string; text: string }[];
}

const DEFS: PieceDef[] = [
  {
    id: 'ode-to-joy',
    title: 'Ode to Joy',
    by: 'Beethoven, Symphony No. 9 (theme)',
    level: 'Beginner',
    bpm: 96,
    meter: [4, 4],
    parts: [
      { name: 'Right hand', text: 'E4 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | E4:1.5 D4:0.5 D4:2 | E4:1 E4 F4 G4 | G4 F4 E4 D4 | C4 C4 D4 E4 | D4:1.5 C4:0.5 C4:2' },
      { name: 'Left hand', text: 'C3+G3:4 | G2+D3 | C3+G3 | G2+D3 | C3+G3 | G2+D3 | C3+G3 | G2+D3:2 C3+G3:2' },
    ],
  },
  {
    id: 'twinkle',
    title: 'Twinkle, Twinkle, Little Star',
    by: 'Traditional',
    level: 'Beginner',
    bpm: 100,
    meter: [4, 4],
    parts: [
      {
        name: 'Right hand',
        text: 'C4 C4 G4 G4 | A4 A4 G4:2 | F4:1 F4 E4 E4 | D4 D4 C4:2 | G4:1 G4 F4 F4 | E4 E4 D4:2 | G4:1 G4 F4 F4 | E4 E4 D4:2 | C4:1 C4 G4 G4 | A4 A4 G4:2 | F4:1 F4 E4 E4 | D4 D4 C4:2',
      },
      { name: 'Left hand', text: 'C3:2 C3 | F3 C3 | F3 C3 | G2 C3 | C3 G2 | C3 G2 | C3 G2 | C3 G2 | C3 C3 | F3 C3 | F3 C3 | G2 C3' },
    ],
  },
  {
    id: 'fur-elise',
    title: 'Für Elise (opening)',
    by: 'Beethoven, WoO 59',
    level: 'Intermediate',
    bpm: 66,
    meter: [3, 8],
    parts: [
      {
        name: 'Right hand',
        text: 'E5:0.25 D#5 | E5 D#5 E5 B4 D5 C5 | A4:0.5 r:0.25 C4:0.25 E4 A4 | B4:0.5 r:0.25 E4:0.25 G#4 B4 | C5:0.5 r:0.25 E4:0.25 E5 D#5 | E5 D#5 E5 B4 D5 C5 | A4:0.5 r:0.25 C4:0.25 E4 A4 | B4:0.5 r:0.25 E4:0.25 C5 B4 | A4:1.5',
      },
      { name: 'Left hand', text: 'r:2 | A2:0.25 E3 A3 r:0.75 | E2:0.25 E3 G#3 r:0.75 | A2:0.25 E3 A3 r:0.75 | r:1.5 | A2:0.25 E3 A3 r:0.75 | E2:0.25 E3 G#3 r:0.75 | A2:0.25 E3 A3:1' },
    ],
  },
  {
    id: 'c-major-scale',
    title: 'C major scale, hands together',
    by: 'Exercise',
    level: 'Beginner',
    bpm: 80,
    meter: [4, 4],
    parts: [
      { name: 'Right hand', text: 'C4 D4 E4 F4 | G4 A4 B4 C5 | B4 A4 G4 F4 | E4 D4 C4:2' },
      { name: 'Left hand', text: 'C3 D3 E3 F3 | G3 A3 B3 C4 | B3 A3 G3 F3 | E3 D3 C3:2' },
    ],
  },
  {
    id: 'four-chords',
    title: 'Four chords: C, G, Am, F',
    by: 'Exercise',
    level: 'Beginner',
    bpm: 84,
    meter: [4, 4],
    parts: [
      // Close voicings that move the least from chord to chord.
      { name: 'Right hand', text: 'C4+E4+G4:4 | B3+D4+G4 | C4+E4+A4 | C4+F4+A4 | C4+E4+G4:4' },
      { name: 'Left hand', text: 'C3:4 | G2 | A2 | F2 | C3' },
    ],
  },
];

export interface Piece {
  id: string;
  title: string;
  by: string;
  level: string;
  score: Score;
}

export const PIECES: Piece[] = DEFS.map((d) => {
  const notes = d.parts.flatMap((p, track) => {
    const r = readNoteText(p.text, track);
    if ('error' in r) throw new Error(`${d.id} ${p.name}: ${r.error}`);
    return r.notes;
  });
  return {
    id: d.id,
    title: d.title,
    by: d.by,
    level: d.level,
    score: {
      title: d.title,
      bpm: d.bpm,
      meter: d.meter,
      tracks: d.parts.map((p, id) => ({ id, name: p.name, voice: 'piano', instrument: 'piano', tuning: 'standard' })),
      notes,
    },
  };
});

/**
 * A piano piece for another instrument: on strings the right-hand tune (bass: the left-hand line)
 * moves by whole octaves into the instrument's first-position range and gets a string and fret
 * for every note; the other hand stays on piano for the app to play underneath.
 */
export function pieceFor(score: Score, instrument: string): Score {
  const inst = INSTRUMENT_BY_ID.get(instrument as never);
  if (!inst || inst.family === 'keyboard') return structuredClone(score);
  const bass = instrument === 'bass4' || instrument === 'bass5';
  const lineTrack = bass ? 1 : 0;
  const line = score.notes.filter((n) => n.track === lineTrack);
  const [lo, hi] = partRange(instrument);
  let shift = 0;
  let best = -1;
  for (const k of [0, -12, 12, -24, 24, -36]) {
    const fit = line.filter((n) => n.midi + k >= lo && n.midi + k <= hi).length;
    if (fit > best) {
      best = fit;
      shift = k;
    }
  }
  const t = getTuning(instrument, inst.tunings[0].id);
  const maxFret = bass ? 12 : 7;
  const placed = line.map((n) => {
    let m = n.midi + shift;
    while (m < lo) m += 12;
    while (m > hi) m -= 12;
    let pos: { string: number; fret: number } | null = null;
    t.strings.forEach((open, s) => {
      const f = m - open;
      if (f >= 0 && f <= maxFret && (!pos || f < pos.fret)) pos = { string: s, fret: f };
    });
    return { ...n, midi: m, track: 0, ...(pos ? pos : {}) };
  });
  const others = score.notes.filter((n) => n.track !== lineTrack).map((n) => ({ ...n, track: 1 }));
  return {
    title: `${score.title} (${inst.name.toLowerCase()})`,
    bpm: score.bpm,
    meter: score.meter,
    tracks: [
      { id: 0, name: inst.name, voice: inst.voice, instrument: inst.id, tuning: inst.tunings[0].id },
      { id: 1, name: 'Piano (the app plays)', voice: 'piano', instrument: 'piano', tuning: 'standard' },
    ],
    notes: [...placed, ...others],
  };
}

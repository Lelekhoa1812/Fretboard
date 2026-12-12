import { readNoteText, type Score } from './score';
import { INSTRUMENT_BY_ID } from '../theory/instruments';
import { arrangeFor } from './arrange';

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
  /** The title off a keyboard, where only the tune is played (no "hands together" on a guitar). */
  oneHand?: string;
  /**
   * The exercise for string instruments that play one note at a time (not bass, which takes the
   * roots, and not keyboards): used when the top note of the right hand's chords would teach nothing.
   */
  line?: { title: string; text: string };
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
    oneHand: 'C major scale, up and down',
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
    // The same chords one note at a time, up and back: each bar is the chord's notes.
    line: { title: 'Broken chords: C, G, Am, F', text: 'C4 E4 G4 E4 | B3 D4 G4 D4 | C4 E4 A4 E4 | C4 F4 A4 F4 | C4 E4 G4:2' },
  },
];

export interface Piece {
  id: string;
  title: string;
  by: string;
  level: string;
  score: Score;
  oneHand?: string;
  /** The one-line version for string instruments other than bass, as a score: see PieceDef.line. */
  line?: { title: string; score: Score };
}

/** A starter piece as the given instrument shows it: its title, and the score under that title. */
export function pieceOn(p: Piece, instrument: string): { title: string; score: Score } {
  const keyboard = INSTRUMENT_BY_ID.get(instrument as never)?.family === 'keyboard';
  if (keyboard) return { title: p.title, score: p.score };
  if (p.line && !/^bass/.test(instrument)) return p.line;
  const title = p.oneHand ?? p.title;
  return { title, score: title === p.score.title ? p.score : { ...p.score, title } };
}

function scoreOf(d: PieceDef, title: string, parts: PieceDef['parts']): Score {
  const notes = parts.flatMap((p, track) => {
    const r = readNoteText(p.text, track);
    if ('error' in r) throw new Error(`${d.id} ${p.name}: ${r.error}`);
    return r.notes;
  });
  return {
    title,
    bpm: d.bpm,
    meter: d.meter,
    tracks: parts.map((p, id) => ({ id, name: p.name, voice: 'piano', instrument: 'piano', tuning: 'standard' })),
    notes,
  };
}

export const PIECES: Piece[] = DEFS.map((d) => ({
  id: d.id,
  title: d.title,
  by: d.by,
  level: d.level,
  ...(d.oneHand ? { oneHand: d.oneHand } : {}),
  // The line is the tune; the left hand stays for the app to play under it.
  ...(d.line ? { line: { title: d.line.title, score: scoreOf(d, d.line.title, [{ name: 'Tune', text: d.line.text }, ...d.parts.slice(1)]) } } : {}),
  score: scoreOf(d, d.title, d.parts),
}));

/** A starter piece for another instrument: see arrangeFor. */
export function pieceFor(score: Score, instrument: string): Score {
  const inst = INSTRUMENT_BY_ID.get(instrument as never);
  const s = arrangeFor(score, instrument).score;
  // "Bass (4-string)" reads as "4-string bass", so the title never nests brackets.
  const name = inst?.name.replace(/^(.+) \((.+)\)$/, '$2 $1').toLowerCase();
  return inst && inst.family !== 'keyboard' ? { ...s, title: `${score.title} (${name})` } : s;
}

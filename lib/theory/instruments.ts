/** Strings are listed lowest-pitched (in physical position) first, as MIDI note numbers. */
export interface Tuning {
  id: string;
  name: string;
  strings: number[];
}

export type InstrumentFamily = 'fretted' | 'bowed' | 'keyboard';

export interface Instrument {
  id: 'guitar' | 'bass4' | 'bass5' | 'ukulele' | 'violin' | 'viola' | 'cello' | 'piano';
  name: string;
  family: InstrumentFamily;
  /** The sound it plays with unless the user picks another (an id from lib/audio/voices). */
  voice: string;
  /**
   * Bowed instruments have no frets: the lines on their fingerboard are semitone guides, and
   * beginners' tapes mark where fingers 1 to 4 stop the string in first position.
   */
  tapes?: { fret: number; finger: number }[];
  defaultFrets: number;
  maxFrets: number;
  /** Markers at these frets (double at 12 and 24). */
  inlays: number[];
  tunings: Tuning[];
  /** Ukulele's re-entrant tuning means the bass note is not the physically lowest string. */
  reentrant?: boolean;
}

export const INSTRUMENTS: Instrument[] = [
  {
    id: 'guitar',
    name: 'Guitar',
    family: 'fretted',
    voice: 'guitar-acoustic',
    defaultFrets: 15,
    maxFrets: 24,
    inlays: [3, 5, 7, 9, 12, 15, 17, 19, 21, 24],
    tunings: [
      { id: 'standard', name: 'Standard (E A D G B E)', strings: [40, 45, 50, 55, 59, 64] },
      { id: 'dropD', name: 'Drop D (D A D G B E)', strings: [38, 45, 50, 55, 59, 64] },
      { id: 'dadgad', name: 'DADGAD', strings: [38, 45, 50, 55, 57, 62] },
      { id: 'openG', name: 'Open G (D G D G B D)', strings: [38, 43, 50, 55, 59, 62] },
      { id: 'openD', name: 'Open D (D A D F♯ A D)', strings: [38, 45, 50, 54, 57, 62] },
      { id: 'halfDown', name: 'Half step down (E♭)', strings: [39, 44, 49, 54, 58, 63] },
    ],
  },
  {
    id: 'bass4',
    name: 'Bass (4-string)',
    family: 'fretted',
    voice: 'bass-electric',
    defaultFrets: 15,
    maxFrets: 24,
    inlays: [3, 5, 7, 9, 12, 15, 17, 19, 21, 24],
    tunings: [
      { id: 'standard', name: 'Standard (E A D G)', strings: [28, 33, 38, 43] },
      { id: 'dropD', name: 'Drop D (D A D G)', strings: [26, 33, 38, 43] },
    ],
  },
  {
    id: 'bass5',
    name: 'Bass (5-string)',
    family: 'fretted',
    voice: 'bass-electric',
    defaultFrets: 15,
    maxFrets: 24,
    inlays: [3, 5, 7, 9, 12, 15, 17, 19, 21, 24],
    tunings: [{ id: 'standard', name: 'Standard (B E A D G)', strings: [23, 28, 33, 38, 43] }],
  },
  {
    id: 'ukulele',
    name: 'Ukulele',
    family: 'fretted',
    voice: 'guitar-nylon',
    defaultFrets: 12,
    maxFrets: 18,
    inlays: [5, 7, 10, 12, 15],
    reentrant: true,
    tunings: [
      { id: 'standard', name: 'Standard (G C E A)', strings: [67, 60, 64, 69] },
      { id: 'lowG', name: 'Low G (G C E A)', strings: [55, 60, 64, 69] },
      { id: 'baritone', name: 'Baritone (D G B E)', strings: [50, 55, 59, 64] },
    ],
  },
  {
    id: 'violin',
    name: 'Violin',
    family: 'bowed',
    voice: 'violin',
    defaultFrets: 12,
    maxFrets: 19,
    inlays: [],
    // First position in a major key: 1 a tone up, 2 a major third, 3 a fourth, 4 a fifth (the next open string).
    tapes: [
      { fret: 2, finger: 1 },
      { fret: 4, finger: 2 },
      { fret: 5, finger: 3 },
      { fret: 7, finger: 4 },
    ],
    tunings: [{ id: 'standard', name: 'Standard (G D A E)', strings: [55, 62, 69, 76] }],
  },
  {
    id: 'viola',
    name: 'Viola',
    family: 'bowed',
    voice: 'viola',
    defaultFrets: 12,
    maxFrets: 17,
    inlays: [],
    tapes: [
      { fret: 2, finger: 1 },
      { fret: 4, finger: 2 },
      { fret: 5, finger: 3 },
      { fret: 7, finger: 4 },
    ],
    tunings: [{ id: 'standard', name: 'Standard (C G D A)', strings: [48, 55, 62, 69] }],
  },
  {
    id: 'cello',
    name: 'Cello',
    family: 'bowed',
    voice: 'cello',
    defaultFrets: 12,
    maxFrets: 19,
    inlays: [],
    // A cellist's hand covers a minor third in first position: one finger per semitone from 1 to 4.
    tapes: [
      { fret: 2, finger: 1 },
      { fret: 3, finger: 2 },
      { fret: 4, finger: 3 },
      { fret: 5, finger: 4 },
    ],
    tunings: [{ id: 'standard', name: 'Standard (C G D A)', strings: [36, 43, 50, 57] }],
  },
  {
    id: 'piano',
    name: 'Piano',
    family: 'keyboard',
    voice: 'piano',
    defaultFrets: 0,
    maxFrets: 0,
    inlays: [],
    // No strings to stop: the keyboard is drawn instead of a neck.
    tunings: [{ id: 'standard', name: '88 keys (A0 to C8)', strings: [] }],
  },
];

export const INSTRUMENT_BY_ID = new Map(INSTRUMENTS.map((i) => [i.id, i]));

export function getTuning(instrumentId: string, tuningId: string): Tuning {
  const inst = INSTRUMENT_BY_ID.get(instrumentId as Instrument['id']) ?? INSTRUMENTS[0];
  return inst.tunings.find((t) => t.id === tuningId) ?? inst.tunings[0];
}

/** Whether an instrument is drawn and taught as a neck with strings (fretted or bowed). */
export const hasStrings = (id: string) => (INSTRUMENT_BY_ID.get(id as Instrument['id'])?.family ?? 'fretted') !== 'keyboard';

/** What the instrument shows notes on, in the words a player uses: no violinist has a fretboard. */
export function surfaceName(id: string): 'fretboard' | 'fingerboard' | 'keys' {
  const family = INSTRUMENT_BY_ID.get(id as Instrument['id'])?.family ?? 'fretted';
  return family === 'keyboard' ? 'keys' : family === 'bowed' ? 'fingerboard' : 'fretboard';
}

/** The 88 keys of a piano, as MIDI numbers. */
export const PIANO_RANGE: [number, number] = [21, 108];

/** Strings are listed lowest-pitched (in physical position) first, as MIDI note numbers. */
export interface Tuning {
  id: string;
  name: string;
  strings: number[];
  /** Fret a capo sits at, 0 or absent for none. The strings above already sound with it on. */
  capo?: number;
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
      { id: 'dStandard', name: 'Whole step down (D G C F A D)', strings: [38, 43, 48, 53, 57, 62] },
      { id: 'dropC', name: 'Drop C (C G C F A D)', strings: [36, 43, 48, 53, 57, 62] },
      { id: 'doubleDropD', name: 'Double drop D (D A D G B D)', strings: [38, 45, 50, 55, 59, 62] },
      { id: 'openE', name: 'Open E (E B E G♯ B E)', strings: [40, 47, 52, 56, 59, 64] },
      { id: 'openA', name: 'Open A (E A E A C♯ E)', strings: [40, 45, 52, 57, 61, 64] },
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
      { id: 'halfDown', name: 'Half step down (E♭)', strings: [27, 32, 37, 42] },
      { id: 'dStandard', name: 'Whole step down (D G C F)', strings: [26, 31, 36, 41] },
      { id: 'dropC', name: 'Drop C (C G C F)', strings: [24, 31, 36, 41] },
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
    tunings: [
      { id: 'standard', name: 'Standard (B E A D G)', strings: [23, 28, 33, 38, 43] },
      { id: 'halfDown', name: 'Half step down (B♭)', strings: [22, 27, 32, 37, 42] },
      { id: 'highC', name: 'High C (E A D G C)', strings: [28, 33, 38, 43, 48] },
    ],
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
      { id: 'dTuning', name: 'D tuning (A D F♯ B)', strings: [69, 62, 66, 71] },
      { id: 'halfDown', name: 'Half step down (G♭ B E♭ A♭)', strings: [66, 59, 63, 68] },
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
    tunings: [
      { id: 'standard', name: 'Standard (G D A E)', strings: [55, 62, 69, 76] },
      { id: 'crossA', name: 'Cross A (A E A E)', strings: [57, 64, 69, 76] },
      { id: 'crossG', name: 'Cross G (G D G D)', strings: [55, 62, 67, 74] },
      { id: 'aeac', name: 'Black mountain rag (A E A C♯)', strings: [57, 64, 69, 73] },
    ],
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
    tunings: [
      { id: 'standard', name: 'Standard (C G D A)', strings: [48, 55, 62, 69] },
      { id: 'halfUp', name: 'Half step up (D♭ A♭ E♭ B♭)', strings: [49, 56, 63, 70] },
    ],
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
    tunings: [
      { id: 'standard', name: 'Standard (C G D A)', strings: [36, 43, 50, 57] },
      { id: 'bach5', name: 'Bach 5th suite (C G D G)', strings: [36, 43, 50, 55] },
      { id: 'kodaly', name: 'Kodály (B F♯ D A)', strings: [35, 42, 50, 57] },
    ],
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

const PC_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
export const MAX_CAPO = 9;
/** How far (in semitones) a string of the player's own tuning may sit from the instrument's standard one. */
export const CUSTOM_REACH = 7;

/**
 * A tuning id carries everything needed to rebuild the tuning, so the neck, the coach, a saved
 * project and a shared link all agree on it without a lookup:
 *   "dropD"                       one of the instrument's own
 *   "custom:38-45-50-55-59-64"    the player's own, as MIDI notes from the first string listed
 *   "standard@2"                  either of those with a capo at fret 2
 */
export function splitTuning(id: string): { base: string; capo: number } {
  const m = /^(.*)@(\d{1,2})$/.exec(id);
  return m ? { base: m[1], capo: Math.min(MAX_CAPO, Number(m[2])) } : { base: id, capo: 0 };
}
export const withCapo = (id: string, capo: number): string => {
  const { base } = splitTuning(id);
  const n = Math.max(0, Math.min(MAX_CAPO, Math.round(capo) || 0));
  return n ? `${base}@${n}` : base;
};
/** Only a fretted instrument takes a capo. */
export const takesCapo = (instrumentId: string) => INSTRUMENT_BY_ID.get(instrumentId as Instrument['id'])?.family === 'fretted';

/** The id of the player's own tuning, or null when a string is missing or out of reach of the instrument. */
export function customTuningId(instrumentId: string, strings: number[]): string | null {
  const std = INSTRUMENT_BY_ID.get(instrumentId as Instrument['id'])?.tunings[0].strings ?? [];
  if (!std.length || strings.length !== std.length) return null;
  if (!strings.every((m, i) => Number.isInteger(m) && Math.abs(m - std[i]) <= CUSTOM_REACH)) return null;
  return `custom:${strings.join('-')}`;
}

function baseTuning(inst: Instrument, id: string): Tuning | null {
  const own = inst.tunings.find((t) => t.id === id);
  if (own) return own;
  if (!id.startsWith('custom:')) return null;
  const strings = id.slice(7).split('-').map(Number);
  return customTuningId(inst.id, strings) === id ? { id, name: `My tuning (${strings.map((m) => PC_NAMES[m % 12]).join(' ')})`, strings } : null;
}

/** Whether an id names a tuning this instrument can have (used for anything read from storage, a link or a model). */
export function isTuning(instrumentId: string, id: string): boolean {
  const inst = INSTRUMENT_BY_ID.get(instrumentId as Instrument['id']);
  if (!inst) return false;
  const { base, capo } = splitTuning(id);
  return !!baseTuning(inst, base) && (capo === 0 || takesCapo(instrumentId));
}

export function getTuning(instrumentId: string, tuningId: string): Tuning {
  const inst = INSTRUMENT_BY_ID.get(instrumentId as Instrument['id']) ?? INSTRUMENTS[0];
  const { base, capo } = splitTuning(tuningId);
  const t = baseTuning(inst, base);
  if (!t) return inst.tunings[0];
  if (!capo || !takesCapo(inst.id)) return t;
  return { id: `${t.id}@${capo}`, name: `${t.name}, capo ${capo}`, strings: t.strings.map((m) => m + capo), capo };
}

/** The strings with no capo on, which is how an instrument is tuned. */
export const openTuning = (instrumentId: string, tuningId: string): Tuning => getTuning(instrumentId, splitTuning(tuningId).base);

/** Whether an instrument is drawn and taught as a neck with strings (fretted or bowed). */
export const hasStrings = (id: string) => (INSTRUMENT_BY_ID.get(id as Instrument['id'])?.family ?? 'fretted') !== 'keyboard';

/** What the instrument shows notes on, in the words a player uses: no violinist has a fretboard. */
export function surfaceName(id: string): 'fretboard' | 'fingerboard' | 'keys' {
  const family = INSTRUMENT_BY_ID.get(id as Instrument['id'])?.family ?? 'fretted';
  return family === 'keyboard' ? 'keys' : family === 'bowed' ? 'fingerboard' : 'fretboard';
}

/** The 88 keys of a piano, as MIDI numbers. */
export const PIANO_RANGE: [number, number] = [21, 108];

/**
 * What one step up a string is called. A bowed string has no frets, and to its players a "position" is where the
 * whole hand sits (third position), so a single step is a semitone.
 */
export const stepWord = (family: InstrumentFamily | undefined): 'fret' | 'semitone' => (family === 'bowed' ? 'semitone' : 'fret');

/** A place on a string: "open", "fret 3", or "3 semitones up" where there are no frets. */
export const placeName = (family: InstrumentFamily | undefined, step: number): string =>
  step === 0 ? 'open' : family === 'bowed' ? `${step} semitone${step === 1 ? '' : 's'} up` : `fret ${step}`;

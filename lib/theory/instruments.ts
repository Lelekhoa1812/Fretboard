/** Strings are listed lowest-pitched (in physical position) first, as MIDI note numbers. */
export interface Tuning {
  id: string;
  name: string;
  strings: number[];
}

export interface Instrument {
  id: 'guitar' | 'bass4' | 'bass5' | 'ukulele';
  name: string;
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
    defaultFrets: 15,
    maxFrets: 24,
    inlays: [3, 5, 7, 9, 12, 15, 17, 19, 21, 24],
    tunings: [{ id: 'standard', name: 'Standard (B E A D G)', strings: [23, 28, 33, 38, 43] }],
  },
  {
    id: 'ukulele',
    name: 'Ukulele',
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
];

export const INSTRUMENT_BY_ID = new Map(INSTRUMENTS.map((i) => [i.id, i]));

export function getTuning(instrumentId: string, tuningId: string): Tuning {
  const inst = INSTRUMENT_BY_ID.get(instrumentId as Instrument['id']) ?? INSTRUMENTS[0];
  return inst.tunings.find((t) => t.id === tuningId) ?? inst.tunings[0];
}

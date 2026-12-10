import { CHORD_QUALITIES, type Chord, buildChord } from './chords';
import {
  type AccidentalPreference,
  type Note,
  bestRootSpelling,
  mod12,
  noteId,
  noteLabel,
  parseInterval,
  pc,
  spell,
} from './notes';

export interface ScaleType {
  id: string;
  name: string;
  family: 'Major & minor' | 'Modes' | 'Pentatonic & blues' | 'Symmetric' | 'Minor variants';
  formula: string[];
  /** Whether diatonic harmony (stacked thirds on each degree) is meaningful. */
  heptatonic: boolean;
}

const s = (id: string, name: string, family: ScaleType['family'], formula: string): ScaleType => {
  const f = formula.split(' ');
  return { id, name, family, formula: f, heptatonic: f.length === 7 };
};

export const SCALE_TYPES: ScaleType[] = [
  s('major', 'major (Ionian)', 'Major & minor', '1 2 3 4 5 6 7'),
  s('minor', 'natural minor (Aeolian)', 'Major & minor', '1 2 b3 4 5 b6 b7'),
  s('harmonicMinor', 'harmonic minor', 'Minor variants', '1 2 b3 4 5 b6 7'),
  s('melodicMinor', 'melodic minor', 'Minor variants', '1 2 b3 4 5 6 7'),
  s('dorian', 'Dorian', 'Modes', '1 2 b3 4 5 6 b7'),
  s('phrygian', 'Phrygian', 'Modes', '1 b2 b3 4 5 b6 b7'),
  s('lydian', 'Lydian', 'Modes', '1 2 3 #4 5 6 7'),
  s('mixolydian', 'Mixolydian', 'Modes', '1 2 3 4 5 6 b7'),
  s('locrian', 'Locrian', 'Modes', '1 b2 b3 4 b5 b6 b7'),
  s('pentatonicMajor', 'major pentatonic', 'Pentatonic & blues', '1 2 3 5 6'),
  s('pentatonicMinor', 'minor pentatonic', 'Pentatonic & blues', '1 b3 4 5 b7'),
  s('blues', 'blues', 'Pentatonic & blues', '1 b3 4 b5 5 b7'),
  s('majorBlues', 'major blues', 'Pentatonic & blues', '1 2 b3 3 5 6'),
  s('wholeTone', 'whole tone', 'Symmetric', '1 2 3 #4 #5 b7'),
  s('diminishedWH', 'diminished (whole–half)', 'Symmetric', '1 2 b3 4 b5 b6 6 7'),
  s('diminishedHW', 'diminished (half–whole)', 'Symmetric', '1 b2 #2 3 #4 5 6 b7'),
  s('phrygianDominant', 'Phrygian dominant', 'Minor variants', '1 b2 3 4 5 b6 b7'),
];

export const SCALE_BY_ID = new Map(SCALE_TYPES.map((t) => [t.id, t]));

export interface ScaleDegree {
  interval: string;
  note: Note;
  id: string;
  label: string;
  pc: number;
}

export interface Scale {
  root: Note;
  type: ScaleType;
  label: string;
  degrees: ScaleDegree[];
}

export function buildScale(root: Note, type: ScaleType): Scale {
  return {
    root,
    type,
    label: `${noteLabel(root)} ${type.name}`,
    degrees: type.formula.map((tok) => {
      const note = spell(root, parseInterval(tok));
      return { interval: tok, note, id: noteId(note), label: noteLabel(note), pc: pc(note) };
    }),
  };
}

export function scaleOnPc(rootPc: number, type: ScaleType, pref: AccidentalPreference): Scale {
  return buildScale(bestRootSpelling(rootPc, type.formula.map(parseInterval), pref), type);
}

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];
const ROMAN_SUFFIX: Record<string, string> = {
  maj: '', m: '', dim: '°', aug: '+',
  maj7: 'maj7', m7: '7', '7': '7', m7b5: 'ø7', dim7: '°7', mMaj7: '(maj7)', augMaj7: '+maj7',
};

export interface DiatonicChord {
  degree: number;
  roman: string;
  chord: Chord;
  function: 'tonic' | 'predominant' | 'dominant';
}

/**
 * Stack thirds on every degree of a seven-note scale and name the result
 * by matching its interval structure against the chord catalogue.
 */
export function diatonicChords(scale: Scale, size: 3 | 4 = 3): DiatonicChord[] {
  if (!scale.type.heptatonic) return [];
  const n = scale.degrees.length;
  return scale.degrees.map((deg, i) => {
    const stack = Array.from({ length: size }, (_, k) => scale.degrees[(i + 2 * k) % n]);
    const semis = stack.map((d) => mod12(d.pc - deg.pc));
    const quality = CHORD_QUALITIES.find((c) => {
      if (c.formula.length !== size) return false;
      const cs = c.formula.map((t) => mod12(parseInterval(t).semitones));
      return cs.every((v, idx) => v === semis[idx]);
    });
    const chord = buildChord(deg.note, quality ?? CHORD_QUALITIES[0]);
    const numeral = ROMAN[i];
    const lower = quality ? ['m', 'dim', 'm7', 'm7b5', 'dim7', 'mMaj7'].includes(quality.id) : false;
    const base = lower ? numeral.toLowerCase() : numeral;
    const roman = base + (quality ? ROMAN_SUFFIX[quality.id] ?? quality.symbol : '?');
    const fn: DiatonicChord['function'] = [0, 2, 5].includes(i) ? 'tonic' : [1, 3].includes(i) ? 'predominant' : 'dominant';
    return { degree: i + 1, roman, chord, function: fn };
  });
}

const MAJOR_STEPS = [2, 2, 1, 2, 2, 2, 1];

/**
 * Keys related to a seven-note scale, spelled from the scale's own degrees:
 * the parent major (for modes of the major scale), the relative minor or
 * major, and the parallel major or minor on the same tonic.
 */
export function relatedKeys(scale: Scale): { relation: string; key: string; root: string; scale: string }[] {
  if (!scale.type.heptatonic) return [];
  const d = scale.degrees;
  const steps = d.map((x, i) => mod12(d[(i + 1) % d.length].pc - x.pc));
  const out: { relation: string; key: string; root: string; scale: string }[] = [];
  for (let i = 0; i < 7; i++) {
    const rot = [...steps.slice(i), ...steps.slice(0, i)];
    if (rot.every((v, k) => v === MAJOR_STEPS[k])) {
      const major = d[i].note;
      const minor = d[(i + 5) % 7].note;
      if (scale.type.id !== 'major') out.push({ relation: scale.type.id === 'minor' ? 'relative major' : 'parent major', key: `${noteLabel(major)} major`, root: noteId(major), scale: 'major' });
      if (scale.type.id !== 'minor') out.push({ relation: scale.type.id === 'major' ? 'relative minor' : 'relative minor of the parent key', key: `${noteLabel(minor)} minor`, root: noteId(minor), scale: 'minor' });
      break;
    }
  }
  const isMajorish = d[2] && mod12(d[2].pc - d[0].pc) === 4;
  out.push({
    relation: isMajorish ? 'parallel minor' : 'parallel major',
    key: `${noteLabel(scale.root)} ${isMajorish ? 'minor' : 'major'}`,
    root: noteId(scale.root),
    scale: isMajorish ? 'minor' : 'major',
  });
  return out;
}

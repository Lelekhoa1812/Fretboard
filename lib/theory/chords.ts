import {
  type AccidentalPreference,
  type Interval,
  type Note,
  bestRootSpelling,
  mod12,
  noteId,
  noteLabel,
  parseInterval,
  parseNote,
  pc,
  spell,
} from './notes';

export interface ChordQuality {
  id: string;
  /** Typeset suffix shown after the root: "maj7", "m7♭5". Empty for major. */
  symbol: string;
  name: string;
  family: 'Triads' | 'Suspended' | 'Sixths' | 'Sevenths' | 'Added tones' | 'Extended' | 'Altered';
  formula: string[];
  /** Tones that may be dropped in a guitar voicing without losing the chord's identity. */
  optional: string[];
  /** Alternative suffix spellings accepted by the chord-symbol parser (notation grammar). */
  aliases: string[];
}

const q = (
  id: string,
  symbol: string,
  name: string,
  family: ChordQuality['family'],
  formula: string,
  optional: string,
  aliases: string[] = [],
): ChordQuality => ({
  id,
  symbol,
  name,
  family,
  formula: formula.split(' '),
  optional: optional ? optional.split(' ') : [],
  aliases,
});

export const CHORD_QUALITIES: ChordQuality[] = [
  q('maj', '', 'major', 'Triads', '1 3 5', '', ['M', 'maj', 'major']),
  q('m', 'm', 'minor', 'Triads', '1 b3 5', '', ['min', 'minor', '-', 'mi']),
  q('dim', '°', 'diminished', 'Triads', '1 b3 b5', '', ['dim', 'o']),
  q('aug', '+', 'augmented', 'Triads', '1 3 #5', '', ['aug', '#5', '+5']),
  q('5', '5', 'power chord', 'Triads', '1 5', '', ['no3']),
  q('sus2', 'sus2', 'suspended second', 'Suspended', '1 2 5', ''),
  q('sus4', 'sus4', 'suspended fourth', 'Suspended', '1 4 5', '', ['sus']),
  q('7sus4', '7sus4', 'dominant seventh, suspended fourth', 'Suspended', '1 4 5 b7', '5', ['7sus']),
  q('9sus4', '9sus4', 'dominant ninth, suspended fourth', 'Suspended', '1 4 5 b7 9', '5', ['9sus']),
  q('6', '6', 'major sixth', 'Sixths', '1 3 5 6', '5', ['maj6', 'M6']),
  q('m6', 'm6', 'minor sixth', 'Sixths', '1 b3 5 6', '5', ['min6', '-6']),
  q('6add9', '6/9', 'six-nine', 'Sixths', '1 3 5 6 9', '5', ['69', '6add9', '6/9']),
  q('m6add9', 'm6/9', 'minor six-nine', 'Sixths', '1 b3 5 6 9', '5', ['m69', 'm6add9', 'm6/9']),
  q('7', '7', 'dominant seventh', 'Sevenths', '1 3 5 b7', '5', ['dom7']),
  q('maj7', 'maj7', 'major seventh', 'Sevenths', '1 3 5 7', '5', ['M7', 'Δ', 'Δ7', 'ma7', 'j7']),
  q('m7', 'm7', 'minor seventh', 'Sevenths', '1 b3 5 b7', '5', ['min7', '-7', 'mi7']),
  q('mMaj7', 'm(maj7)', 'minor major seventh', 'Sevenths', '1 b3 5 7', '5', ['mM7', 'mmaj7', 'm(maj7)', '-maj7', 'minmaj7']),
  q('m7b5', 'm7♭5', 'half-diminished seventh', 'Sevenths', '1 b3 b5 b7', '', ['ø', 'ø7', 'm7-5', 'min7b5', '-7b5']),
  q('dim7', '°7', 'diminished seventh', 'Sevenths', '1 b3 b5 bb7', '', ['dim7', 'o7']),
  q('augMaj7', '+maj7', 'augmented major seventh', 'Sevenths', '1 3 #5 7', '', ['maj7#5', '+M7', 'augmaj7']),
  q('aug7', '+7', 'augmented seventh', 'Sevenths', '1 3 #5 b7', '', ['7#5', '7+5', 'aug7']),
  q('add9', 'add9', 'added ninth', 'Added tones', '1 3 5 9', '5', ['add2']),
  q('madd9', 'm(add9)', 'minor added ninth', 'Added tones', '1 b3 5 9', '5', ['madd9', 'm(add9)', 'madd2']),
  q('add11', 'add11', 'added eleventh', 'Added tones', '1 3 5 11', '5', ['add4']),
  q('9', '9', 'dominant ninth', 'Extended', '1 3 5 b7 9', '5'),
  q('maj9', 'maj9', 'major ninth', 'Extended', '1 3 5 7 9', '5', ['M9', 'Δ9']),
  q('m9', 'm9', 'minor ninth', 'Extended', '1 b3 5 b7 9', '5', ['min9', '-9']),
  q('11', '11', 'dominant eleventh', 'Extended', '1 5 b7 9 11', '5 9', []),
  q('m11', 'm11', 'minor eleventh', 'Extended', '1 b3 5 b7 9 11', '5 9', ['min11', '-11']),
  q('13', '13', 'dominant thirteenth', 'Extended', '1 3 5 b7 9 13', '5 9', []),
  q('maj13', 'maj13', 'major thirteenth', 'Extended', '1 3 5 7 9 13', '5 9', ['M13', 'Δ13']),
  q('m13', 'm13', 'minor thirteenth', 'Extended', '1 b3 5 b7 9 13', '5 9', ['min13', '-13']),
  q('7b9', '7♭9', 'dominant seventh flat nine', 'Altered', '1 3 5 b7 b9', '5'),
  q('7#9', '7♯9', 'dominant seventh sharp nine', 'Altered', '1 3 5 b7 #9', '5'),
  q('7b5', '7♭5', 'dominant seventh flat five', 'Altered', '1 3 b5 b7', ''),
  q('7#11', '7♯11', 'dominant seventh sharp eleven', 'Altered', '1 3 5 b7 #11', '5'),
  q('7b13', '7♭13', 'dominant seventh flat thirteen', 'Altered', '1 3 5 b7 b13', '5'),
  q('maj7#11', 'maj7♯11', 'major seventh sharp eleven', 'Altered', '1 3 5 7 #11', '5', ['M7#11', 'Δ#11']),
  q('7alt', '7alt', 'altered dominant', 'Altered', '1 3 b7 b9 #9 b13', 'b9 b13', ['alt']),
];

export const QUALITY_BY_ID = new Map(CHORD_QUALITIES.map((c) => [c.id, c]));

export function getQuality(id: string): ChordQuality | undefined {
  return QUALITY_BY_ID.get(id);
}

export interface ChordTone {
  interval: string;
  note: Note;
  id: string;
  label: string;
  pc: number;
  optional: boolean;
}

export interface Chord {
  root: Note;
  quality: ChordQuality;
  bass?: Note;
  symbol: string; // ASCII id, e.g. "F#m7b5" or "C/E"
  label: string; // typeset, e.g. "F♯m7♭5"
  name: string; // "F♯ half-diminished seventh"
  tones: ChordTone[];
}

export function buildChord(root: Note, quality: ChordQuality, bass?: Note): Chord {
  const tones = quality.formula.map((tok) => {
    const iv = parseInterval(tok);
    const note = spell(root, iv);
    return {
      interval: tok,
      note,
      id: noteId(note),
      label: noteLabel(note),
      pc: pc(note),
      optional: quality.optional.includes(tok),
    };
  });
  const asciiSuffix = quality.id === 'maj' ? '' : quality.id;
  const bassPart = bass && pc(bass) !== pc(root) ? `/${noteId(bass)}` : '';
  const bassLabel = bass && pc(bass) !== pc(root) ? `/${noteLabel(bass)}` : '';
  return {
    root,
    quality,
    bass: bassPart ? bass : undefined,
    symbol: `${noteId(root)}${asciiSuffix}${bassPart}`,
    label: `${noteLabel(root)}${quality.symbol}${bassLabel}`,
    name: `${noteLabel(root)} ${quality.name}${bassLabel ? ` over ${noteLabel(bass!)}` : ''}`,
    tones,
  };
}

/** Chord on a pitch class, with a sensible root spelling. */
export function chordOnPc(rootPc: number, quality: ChordQuality, pref: AccidentalPreference): Chord {
  const root = bestRootSpelling(rootPc, quality.formula.map(parseInterval), pref);
  return buildChord(root, quality);
}

// ---------------------------------------------------------------------------
// Chord-symbol parser: a deterministic grammar for written chord symbols
// (root, suffix, optional slash bass). It never interprets natural language.
// ---------------------------------------------------------------------------

const normaliseSuffix = (s: string) =>
  s.replace(/♯/g, '#').replace(/♭/g, 'b').replace(/\s+/g, '').replace(/^\((.*)\)$/, '$1');

const SUFFIX_INDEX: Array<[string, ChordQuality]> = (() => {
  const entries: Array<[string, ChordQuality]> = [];
  for (const c of CHORD_QUALITIES) {
    const forms = new Set([c.id, normaliseSuffix(c.symbol), ...c.aliases.map(normaliseSuffix)]);
    for (const f of forms) entries.push([f, c]);
  }
  entries.push(['', QUALITY_BY_ID.get('maj')!]);
  return entries;
})();

export function parseChordSymbol(input: string): Chord | null {
  const raw = input.trim();
  const m = /^([A-Ga-g](?:##|bb|#|b|♯|♭)?)(.*?)(?:\/([A-Ga-g](?:#|b|♯|♭)?))?$/.exec(raw);
  if (!m) return null;
  const root = parseNote(m[1]);
  if (!root) return null;
  const suffix = normaliseSuffix(m[2] ?? '');
  // Exact match first (case-sensitive, so "M7" stays major seventh and "m7" minor seventh).
  let quality = SUFFIX_INDEX.find(([s]) => s === suffix)?.[1];
  if (!quality) quality = SUFFIX_INDEX.find(([s]) => s.toLowerCase() === suffix.toLowerCase() && s !== 'M' && s !== 'M7')?.[1];
  if (!quality) return null;
  const bass = m[3] ? parseNote(m[3]) ?? undefined : undefined;
  return buildChord(root, quality, bass);
}

// ---------------------------------------------------------------------------
// Identification: which chords explain a set of pitch classes?
// Used by the fretboard ("what chord am I holding?") and by audio detection.
// ---------------------------------------------------------------------------

export interface ChordMatch {
  chord: Chord;
  score: number; // 0..1
  missing: string[];
  extra: number[];
}

export function identifyChord(
  pitchClasses: number[],
  options: { bassPc?: number; pref?: AccidentalPreference; weights?: number[] } = {},
): ChordMatch[] {
  const pref = options.pref ?? 'flats';
  const present = new Set(pitchClasses.map(mod12));
  if (present.size < 2) return [];
  const weights = options.weights;
  const results: ChordMatch[] = [];
  for (let rootPc = 0; rootPc < 12; rootPc++) {
    for (const quality of CHORD_QUALITIES) {
      const ivs = quality.formula.map(parseInterval);
      const tonePcs = ivs.map((iv) => mod12(rootPc + iv.semitones));
      const required = quality.formula.filter((t) => !quality.optional.includes(t));
      const missing = quality.formula.filter((t, i) => !present.has(tonePcs[i]) && required.includes(t));
      const chordSet = new Set(tonePcs);
      const extra = [...present].filter((p) => !chordSet.has(p));
      if (!present.has(rootPc) && options.bassPc === undefined) continue;
      const covered = quality.formula.filter((_, i) => present.has(tonePcs[i])).length;
      let score =
        covered / quality.formula.length - missing.length * 0.35 - extra.length * 0.3 - (present.has(rootPc) ? 0 : 0.25);
      if (weights) {
        const energyIn = [...chordSet].reduce((s, p) => s + (weights[p] ?? 0), 0);
        const total = weights.reduce((s, w) => s + w, 0) || 1;
        score = score * 0.5 + (energyIn / total) * 0.5;
      }
      if (options.bassPc !== undefined) score += options.bassPc === rootPc ? 0.15 : 0;
      // Prefer simpler chords when they explain everything equally well.
      score -= quality.formula.length * 0.01;
      if (missing.length > 1) continue;
      const chord = chordOnPc(rootPc, quality, pref);
      if (options.bassPc !== undefined && options.bassPc !== rootPc && chordSet.has(options.bassPc)) {
        const bassTone = chord.tones.find((t) => t.pc === options.bassPc);
        if (bassTone) {
          results.push({ chord: buildChord(chord.root, quality, bassTone.note), score, missing, extra });
          continue;
        }
      }
      results.push({ chord, score, missing, extra });
    }
  }
  return results.sort((a, b) => b.score - a.score).slice(0, 8).map((r) => ({ ...r, score: Math.max(0, Math.min(1, r.score)) }));
}

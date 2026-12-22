import { type Chord, getQuality, chordOnPc, identifyChord, parseChordSymbol, CHORD_QUALITIES } from './theory/chords';
import { getTuning, hasStrings, INSTRUMENT_BY_ID, PIANO_RANGE } from './theory/instruments';
import { keyName, pianoChord } from './theory/piano';
import { mod12, noteFromPc, noteLabel, type AccidentalPreference } from './theory/notes';
import { SCALE_BY_ID, diatonicChords, scaleOnPc, type Scale } from './theory/scales';
import { findVoicings, type Voicing } from './theory/voicings';
import type { WorkbenchState } from '@/components/state';

/**
 * Turns workbench state into exactly what the fretboard draws. Pure, so the
 * same logic serves the UI, the coach context and the tests.
 */

export type MarkRole = 'root' | 'tone' | 'scale' | 'note' | 'tapped';

export interface Mark {
  string: number;
  fret: number;
  role: MarkRole;
  label: string; // note name
  interval?: string;
  finger?: number;
}

export interface LegendItem {
  interval?: string;
  label: string;
  role: MarkRole;
}

export interface Display {
  title: string;
  symbol?: string;
  subtitle: string;
  legend: LegendItem[];
  marks: Mark[];
  muted: number[]; // strings muted in a voicing
  range: [number, number] | null;
  chord?: Chord;
  scale?: Scale;
  voicings?: Voicing[];
  voicing?: Voicing;
  identified?: { symbol: string; label: string; name: string }[];
  focusText: string; // compact description for the coach
  /** Piano only: the keys to light, by MIDI number. */
  keys?: KeyMark[];
}

export interface KeyMark {
  midi: number;
  role: MarkRole;
  label: string;
  interval?: string;
}

const INVERSIONS = ['Root position', 'First inversion', 'Second inversion', 'Third inversion'];
/** The chord inversion a piano shows, kept in voicingId as "inv1" and so on. */
export const inversionOf = (s: WorkbenchState) => Math.max(0, Number(/^inv(\d)$/.exec(s.voicingId ?? '')?.[1] ?? 0));
export const inversionName = (i: number) => INVERSIONS[i] ?? `Inversion ${i}`;

const DEGREE_NAMES: Record<string, string> = {
  '1': 'root', b2: 'minor 2nd', '2': '2nd', b3: 'minor 3rd', '#2': 'augmented 2nd', '3': 'major 3rd', '4': '4th',
  '#4': 'augmented 4th', b5: 'diminished 5th', '5': '5th', '#5': 'augmented 5th', b6: 'minor 6th', '6': '6th',
  bb7: 'diminished 7th', b7: 'minor 7th', '7': 'major 7th', b9: 'flat 9th', '9': '9th', '#9': 'sharp 9th',
  '11': '11th', '#11': 'sharp 11th', b13: 'flat 13th', '13': '13th',
};
export const degreeName = (iv: string) => DEGREE_NAMES[iv] ?? iv;

/** Interval tokens as engraved: ♭3, ♯11. */
export const typesetInterval = (iv: string) => iv.replace(/bb/g, '𝄫').replace(/b/g, '♭').replace(/#/g, '♯');

export function currentChord(s: WorkbenchState): Chord {
  const q = getQuality(s.chordQuality) ?? CHORD_QUALITIES[0];
  return chordOnPc(s.rootPc, q, s.accidentals);
}

export function computeDisplay(s: WorkbenchState): Display {
  const d = computeNeck(s);
  return hasStrings(s.instrument) ? d : withKeys(s, d);
}

/**
 * The piano's picture of the same focus: a chord as one voicing around middle C, a scale or a
 * set of notes on every key of that name, and keys the user pressed.
 */
function withKeys(s: WorkbenchState, d: Display): Display {
  const name = (m: number) => keyName(m, (p) => noteLabel(noteFromPc(p, s.accidentals)));
  const all = (pcs: Map<number, { role: MarkRole; label: string; interval?: string }>) => {
    const out: KeyMark[] = [];
    for (let m = PIANO_RANGE[0]; m <= PIANO_RANGE[1]; m++) {
      const k = pcs.get(mod12(m));
      if (k) out.push({ midi: m, ...k });
    }
    return out;
  };
  if (s.coachNotes?.length) return { ...d, keys: all(new Map(s.coachNotes.map((p) => [mod12(p), { role: 'note' as const, label: noteLabel(noteFromPc(p, s.accidentals)) }]))) };
  if (d.scale) return { ...d, keys: all(new Map(d.scale.degrees.map((g) => [g.pc, { role: g.interval === '1' ? ('root' as const) : ('scale' as const), label: g.label, interval: g.interval }]))) };
  if (d.chord) {
    const inv = Math.min(inversionOf(s), d.chord.tones.length - 1);
    const byPc = new Map(d.chord.tones.map((t) => [t.pc, t]));
    const midis = pianoChord(d.chord.tones.map((t) => t.pc), d.chord.tones[0].pc, inv);
    const keys = midis.map((m) => {
      const t = byPc.get(mod12(m))!;
      return { midi: m, role: t.interval === '1' ? ('root' as const) : ('tone' as const), label: t.label, interval: t.interval };
    });
    return { ...d, keys, voicings: undefined, voicing: undefined, muted: [], subtitle: s.caption ?? `${inversionName(inv)}: ${midis.map(name).join(' ')}`, focusText: `${d.chord.symbol}, piano ${inversionName(inv).toLowerCase()} ${midis.map(name).join(' ')}` };
  }
  // Notes view: the names picked light every key of that name; pressed keys are marked as tapped.
  const keys = all(new Map(s.notePcs.map((p) => [p, { role: 'note' as const, label: noteLabel(noteFromPc(p, s.accidentals)) }])));
  for (const m of pianoTaps(s)) {
    const k = keys.find((x) => x.midi === m);
    if (k) k.role = 'tapped';
    else keys.push({ midi: m, role: 'tapped', label: noteLabel(noteFromPc(mod12(m), s.accidentals)) });
  }
  return { ...d, keys };
}

/** Keys pressed in the notes view, stored in tapped as "k:60". */
export const pianoTaps = (s: WorkbenchState) => s.tapped.filter((k) => k.startsWith('k:')).map((k) => Number(k.slice(2))).filter(Number.isFinite);

function computeNeck(s: WorkbenchState): Display {
  const tuning = getTuning(s.instrument, s.tuning);
  const frets = Math.min(s.frets, (INSTRUMENT_BY_ID.get(s.instrument)?.maxFrets ?? 24) - (tuning.capo ?? 0));

  if (s.coachNotes && s.coachNotes.length) {
    const set = new Set(s.coachNotes);
    const marks = allPositions(tuning.strings, frets, set).map((p) => ({
      ...p,
      role: 'note' as const,
      label: noteLabel(noteFromPc(p.pc, s.accidentals)),
    }));
    const labels = s.coachNotes.map((p) => noteLabel(noteFromPc(p, s.accidentals)));
    return {
      title: labels.join(' · '),
      subtitle: s.caption ?? 'Notes from the coach',
      legend: labels.map((l) => ({ label: l, role: 'note' })),
      marks: clip(marks, s.range),
      muted: [],
      range: s.range,
      focusText: `notes ${labels.join(' ')}`,
    };
  }

  if (s.view === 'notes') return notesDisplay(s, tuning.strings, frets);

  if (s.view === 'scales' || s.view === 'keys') {
    const typeId = s.view === 'keys' ? s.keyScale : s.scaleType;
    const type = SCALE_BY_ID.get(typeId) ?? SCALE_BY_ID.get('major')!;
    const scale = scaleOnPc(s.rootPc, type, s.accidentals);
    const byPc = new Map(scale.degrees.map((d) => [d.pc, d]));
    const marks: Mark[] = allPositions(tuning.strings, frets, new Set(byPc.keys())).map((p) => {
      const d = byPc.get(p.pc)!;
      return { string: p.string, fret: p.fret, role: d.interval === '1' ? 'root' : 'scale', label: d.label, interval: d.interval };
    });
    // The mode's other name, "(Ionian)", stays in the scale menu; the heading is the plain name.
    const title = s.view === 'keys' ? `${noteLabel(scale.root)} ${type.id === 'major' ? 'major' : type.name}` : scale.label.replace(/\s*\([^)]*\)$/, '');
    return {
      title,
      subtitle: s.caption ?? (s.view === 'keys' ? 'Key and its diatonic chords' : `${type.formula.length}-note scale`),
      legend: scale.degrees.map((d) => ({ interval: d.interval, label: d.label, role: d.interval === '1' ? 'root' : 'scale' })),
      marks: clip(marks, s.range),
      muted: [],
      range: s.range,
      scale,
      focusText: `${s.view === 'keys' ? 'key of' : 'scale'} ${title}${s.range ? `, frets ${s.range[0]}–${s.range[1]}` : ''}`,
    };
  }

  // Chords
  const chord = currentChord(s);
  const voicings = findVoicings(chord, tuning, { maxFret: frets, limit: 10 });
  let voicing = s.voicingId ? voicings.find((v) => v.id === s.voicingId) : undefined;
  if (s.voicingId && !voicing) voicing = voicingFromId(s.voicingId, chord, tuning.strings);
  const toneByPc = new Map(chord.tones.map((t) => [t.pc, t]));
  let marks: Mark[];
  let muted: number[] = [];
  if (voicing) {
    marks = voicing.notes.map((n) => ({
      string: n.string,
      fret: n.fret,
      role: n.interval === '1' ? 'root' : 'tone',
      label: n.label,
      interval: n.interval,
      finger: n.finger || undefined,
    }));
    muted = voicing.frets.map((f, i) => (f === null ? i : -1)).filter((i) => i >= 0);
  } else {
    marks = allPositions(tuning.strings, frets, new Set(toneByPc.keys())).map((p) => {
      const t = toneByPc.get(p.pc)!;
      return { string: p.string, fret: p.fret, role: t.interval === '1' ? 'root' : 'tone', label: t.label, interval: t.interval };
    });
    marks = clip(marks, s.range);
  }
  return {
    title: chord.name,
    symbol: chord.label,
    subtitle: s.caption ?? (voicing ? `Voicing ${voicing.id.replace(/-/g, ' ')}` : 'Every chord tone on the neck'),
    legend: chord.tones.map((t) => ({ interval: t.interval, label: t.label, role: t.interval === '1' ? 'root' : 'tone' })),
    marks,
    muted,
    range: voicing ? null : s.range,
    chord,
    voicings,
    voicing,
    focusText: `${chord.symbol}${voicing ? `, voicing ${voicing.id}` : ''}${s.range && !voicing ? `, frets ${s.range[0]}–${s.range[1]}` : ''}`,
  };
}

function notesDisplay(s: WorkbenchState, strings: number[], frets: number): Display {
  const tappedPositions = s.tapped.map((k) => {
    const [st, f] = k.split(':').map(Number);
    return { string: st, fret: f, pc: mod12(strings[st] + f), midi: strings[st] + f };
  }).filter((p) => p.string < strings.length && p.fret <= frets);
  const pcs = new Set([...s.notePcs, ...tappedPositions.map((p) => p.pc)]);
  const marks: Mark[] = allPositions(strings, frets, new Set(s.notePcs)).map((p) => ({
    string: p.string,
    fret: p.fret,
    role: 'note',
    label: noteLabel(noteFromPc(p.pc, s.accidentals)),
  }));
  for (const p of tappedPositions) {
    if (!marks.some((m) => m.string === p.string && m.fret === p.fret)) {
      marks.push({ string: p.string, fret: p.fret, role: 'tapped', label: noteLabel(noteFromPc(p.pc, s.accidentals)) });
    } else {
      const m = marks.find((m) => m.string === p.string && m.fret === p.fret)!;
      m.role = 'tapped';
    }
  }
  // Read the notes from the bass up: tapped positions by pitch, then names picked above.
  const pressed = pianoTaps(s).map((m) => ({ pc: mod12(m), midi: m }));
  const byPitch = [...tappedPositions, ...pressed].sort((a, b) => a.midi - b.midi).map((p) => p.pc);
  const sorted = [...new Set([...byPitch, ...s.notePcs])];
  void pcs;
  const lowest = [...tappedPositions, ...pressed];
  const bass = lowest.length ? lowest.reduce((a, b) => (a.midi <= b.midi ? a : b)).pc : undefined;
  const identified = sorted.length >= 2
    ? identifyChord(sorted, { bassPc: bass, pref: s.accidentals }).slice(0, 3).map((m) => ({ symbol: m.chord.symbol, label: m.chord.label, name: m.chord.name }))
    : [];
  const labels = sorted.map((p) => noteLabel(noteFromPc(p, s.accidentals)));
  return {
    title: labels.length ? labels.join(' · ') : 'Notes',
    subtitle: identified.length ? `Reads as ${identified[0].label}` : labels.length ? 'Add another note to name a chord' : hasStrings(s.instrument) ? (INSTRUMENT_BY_ID.get(s.instrument)?.family === 'bowed' ? 'Tap a string on the neck, or a note name below' : 'Tap frets on the neck or note names below') : 'Press keys or pick note names below',
    legend: labels.map((l) => ({ label: l, role: 'note' })),
    marks: clip(marks, s.range),
    muted: [],
    range: s.range,
    identified,
    focusText: labels.length ? `notes ${labels.join(' ')}${identified.length ? ` (reads as ${identified[0].symbol})` : ''}` : 'notes view, nothing selected',
  };
}

function allPositions(strings: number[], frets: number, pcs: Set<number>) {
  const out: { string: number; fret: number; pc: number }[] = [];
  strings.forEach((open, si) => {
    for (let f = 0; f <= frets; f++) if (pcs.has(mod12(open + f))) out.push({ string: si, fret: f, pc: mod12(open + f) });
  });
  return out;
}

function clip(marks: Mark[], range: [number, number] | null): Mark[] {
  if (!range) return marks;
  return marks.filter((m) => m.fret >= range[0] && m.fret <= range[1]);
}

/** A voicing the coach named that the search did not rank: rebuild it from its fret list. */
function voicingFromId(id: string, chord: Chord, strings: number[]): Voicing | undefined {
  const parts = id.split('-');
  if (parts.length !== strings.length) return undefined;
  const frets = parts.map((p) => (p === 'x' ? null : Number(p)));
  const toneByPc = new Map(chord.tones.map((t) => [t.pc, t]));
  const notes = frets.flatMap((f, i) => {
    if (f === null) return [];
    const midi = strings[i] + f;
    const t = toneByPc.get(mod12(midi));
    return [{ string: i, fret: f, midi, pc: mod12(midi), interval: t?.interval ?? '?', label: t?.label ?? noteLabel(noteFromPc(mod12(midi), 'flats')), finger: 0 }];
  });
  if (!notes.length) return undefined;
  const fretted = frets.filter((f): f is number => f !== null && f > 0);
  return {
    id,
    frets,
    fingers: frets.map(() => null),
    notes,
    baseFret: fretted.length ? Math.min(...fretted) : 1,
    bassInterval: notes.reduce((a, b) => (a.midi <= b.midi ? a : b)).interval,
    span: fretted.length ? Math.max(...fretted) - Math.min(...fretted) + 1 : 0,
    score: 0,
    tags: ['from coach'],
  };
}

export function keyChords(s: WorkbenchState) {
  const type = SCALE_BY_ID.get(s.keyScale) ?? SCALE_BY_ID.get('major')!;
  return diatonicChords(scaleOnPc(s.rootPc, type, s.accidentals), s.keySevenths ? 4 : 3);
}

export function preferredNoteName(pc: number, pref: AccidentalPreference) {
  return noteLabel(noteFromPc(pc, pref));
}

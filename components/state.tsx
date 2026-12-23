'use client';

import { createContext, useContext, useEffect, useMemo, useReducer, type ReactNode } from 'react';
import type { AccidentalPreference } from '@/lib/theory/notes';
import { INSTRUMENT_BY_ID, isTuning, type Instrument } from '@/lib/theory/instruments';

import { readShare } from '@/lib/share';
import { getQuality } from '@/lib/theory/chords';
import { SCALE_BY_ID } from '@/lib/theory/scales';

export type View = 'notes' | 'chords' | 'scales' | 'keys';
export type Labels = 'notes' | 'intervals';

export interface Progression {
  title: string;
  key?: string;
  bpm: number;
  beatsPerChord: number;
  chords: string[];
  /** Optional groove id: play each chord as one bar of this strumming or picking pattern. */
  groove?: string;
}

export interface WorkbenchState {
  instrument: Instrument['id'];
  tuning: string;
  accidentals: AccidentalPreference;
  frets: number;
  view: View;
  labels: Labels;
  rootPc: number;
  chordQuality: string;
  scaleType: string;
  keyScale: string;
  keySevenths: boolean;
  /** Notes view: selected pitch classes. */
  notePcs: number[];
  /** Notes view: individually tapped positions "string:fret". */
  tapped: string[];
  voicingId: string | null;
  range: [number, number] | null;
  caption: string | null;
  /** Free note set shown by the coach (kind=notes). */
  coachNotes: number[] | null;
  progression: Progression | null;
  progressionIndex: number;
  theme: 'light' | 'dark' | 'system';
  /** Left-handed: the neck is drawn mirrored, nut on the right (or the lowest string on the right, upright). */
  leftHanded: boolean;
  /** The sound played: a voice id from lib/audio/voices, or 'auto' for the instrument's own. */
  sound: string;
  /** The pitch of A4 in hertz: the tuner measures against it and every sound follows it. */
  a4: number;
  /** The player's own tunings, by instrument, as tuning ids ("custom:38-45-50-55-59-64"). */
  customTunings: Record<string, string[]>;
  /** The find-the-note game is open in place of the explorer. */
  training: boolean;
}

export const A4_RANGE = [415, 466] as const;

export const initialState: WorkbenchState = {
  instrument: 'guitar',
  tuning: 'standard',
  accidentals: 'flats',
  frets: 15,
  view: 'chords',
  labels: 'notes',
  rootPc: 0,
  chordQuality: 'maj',
  scaleType: 'major',
  keyScale: 'major',
  keySevenths: false,
  notePcs: [],
  tapped: [],
  voicingId: null,
  range: null,
  caption: null,
  coachNotes: null,
  progression: null,
  progressionIndex: 0,
  theme: 'system',
  leftHanded: false,
  sound: 'auto',
  a4: 440,
  customTunings: {},
  training: false,
};

/**
 * Switching instrument, wherever it is done (the top bar, the Playground's row, a piece that
 * needs another instrument): its first tuning, a fret count it has, and nothing left selected
 * from the old neck. There is one instrument in the app, so every view agrees on it.
 */
export function instrumentPatch(state: WorkbenchState, id: Instrument['id']): Partial<WorkbenchState> {
  const next = INSTRUMENT_BY_ID.get(id);
  if (!next) return {};
  if (id === state.instrument) return {};
  // The piano has no frets: the neck keeps its own setting for when the player comes back to it.
  const frets = next.maxFrets ? Math.min(state.frets || next.defaultFrets, next.maxFrets) : state.frets;
  return { instrument: next.id, tuning: next.tunings[0].id, frets, voicingId: null, range: null, tapped: [] };
}

export type Action =
  | { type: 'set'; patch: Partial<WorkbenchState> }
  | { type: 'view'; view: View }
  | { type: 'root'; pc: number }
  | { type: 'toggleNote'; pc: number }
  | { type: 'tap'; key: string }
  | { type: 'clearNotes' }
  | { type: 'progressionStep'; index: number };

function reducer(state: WorkbenchState, action: Action): WorkbenchState {
  switch (action.type) {
    case 'set': {
      // An instrument the app does not have (a stale link, a model's guess) is dropped, not trusted:
      // the top bar and every panel read its name and tunings.
      if (action.patch.instrument !== undefined && !INSTRUMENT_BY_ID.has(action.patch.instrument)) {
        const { instrument: _i, tuning: _t, ...rest } = action.patch;
        return { ...state, ...rest };
      }
      const next = { ...state, ...action.patch };
      // A tuning the instrument cannot have (an old setting, a model's guess) falls back to its first one.
      if (!isTuning(next.instrument, next.tuning)) next.tuning = INSTRUMENT_BY_ID.get(next.instrument)!.tunings[0].id;
      // Anything that puts something on the neck closes the game that was covering it.
      if (action.patch.training === undefined && (action.patch.view || action.patch.coachNotes)) next.training = false;
      return next;
    }
    case 'view':
      return { ...state, view: action.view, training: false, voicingId: null, caption: null, coachNotes: null };
    case 'root':
      return { ...state, rootPc: action.pc, voicingId: null, caption: null, coachNotes: null };
    case 'toggleNote': {
      const has = state.notePcs.includes(action.pc);
      return { ...state, notePcs: has ? state.notePcs.filter((p) => p !== action.pc) : [...state.notePcs, action.pc], coachNotes: null };
    }
    case 'tap': {
      // A piano key ("k:60") toggles on its own: two hands can hold any keys at once.
      if (action.key.startsWith('k:')) return { ...state, tapped: state.tapped.includes(action.key) ? state.tapped.filter((k) => k !== action.key) : [...state.tapped, action.key] };
      // one tapped fret per string, like a real hand
      const [s] = action.key.split(':');
      const others = state.tapped.filter((k) => k.split(':')[0] !== s);
      const already = state.tapped.includes(action.key);
      return { ...state, tapped: already ? others : [...others, action.key] };
    }
    case 'clearNotes':
      return { ...state, notePcs: [], tapped: [], coachNotes: null };
    case 'progressionStep':
      return { ...state, progressionIndex: action.index };
  }
}

const PERSIST_KEYS: (keyof WorkbenchState)[] = [
  'instrument',
  'tuning',
  'accidentals',
  'frets',
  'view',
  'labels',
  'rootPc',
  'chordQuality',
  'scaleType',
  'keyScale',
  'keySevenths',
  'theme',
  'leftHanded',
  'progression',
  'sound',
  'a4',
  'customTunings',
];
const STORAGE_KEY = 'fretboard.workbench.v2';

/** What each saved setting must look like. A damaged or hand-edited one is left at its default. */
const oneOf = (...all: string[]) => (v: unknown) => all.includes(v as string);
const text = (v: unknown) => typeof v === 'string';
const flag = (v: unknown) => typeof v === 'boolean';
const whole = (lo: number, hi: number) => (v: unknown) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;
const texts = (v: unknown) => Array.isArray(v) && v.every(text);
const SAVED: Partial<Record<keyof WorkbenchState, (v: any) => boolean>> = {
  instrument: (v) => INSTRUMENT_BY_ID.has(v),
  tuning: text,
  accidentals: oneOf('sharps', 'flats'),
  frets: whole(1, 36),
  view: oneOf('notes', 'chords', 'scales', 'keys'),
  labels: oneOf('notes', 'intervals'),
  rootPc: whole(0, 11),
  chordQuality: (v) => !!getQuality(v),
  scaleType: (v) => SCALE_BY_ID.has(v),
  keyScale: (v) => !!SCALE_BY_ID.get(v)?.heptatonic,
  keySevenths: flag,
  notePcs: (v) => Array.isArray(v) && v.every(whole(0, 11)),
  theme: oneOf('light', 'dark', 'system'),
  leftHanded: flag,
  progression: (v) => v === null || (!!v && text(v.title) && Number.isFinite(v.bpm) && Number.isFinite(v.beatsPerChord) && texts(v.chords) && v.chords.length > 0),
  sound: text,
  a4: (v) => Number.isFinite(v) && v >= A4_RANGE[0] && v <= A4_RANGE[1],
  customTunings: (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every(texts),
};

export function cleanSaved(raw: unknown): Partial<WorkbenchState> {
  const from = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [k, sound] of Object.entries(SAVED)) if (from[k] !== undefined && sound!(from[k])) out[k] = from[k];
  // A tuning belongs to its instrument: without the instrument it means nothing.
  if (from.instrument !== undefined && out.instrument === undefined) delete out.tuning;
  return out as Partial<WorkbenchState>;
}

const Ctx = createContext<{ state: WorkbenchState; dispatch: (a: Action) => void } | null>(null);

export function WorkbenchProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initialState);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        dispatch({ type: 'set', patch: cleanSaved(JSON.parse(raw)) });
      }
      // A shared link shows what it names, over whatever was here before.
      const shared = readShare(window.location.search);
      if (shared) {
        dispatch({ type: 'set', patch: shared });
        history.replaceState(null, '', window.location.pathname);
      }
    } catch {
      /* first visit or storage unavailable */
    }
  }, []);

  useEffect(() => {
    const id = setTimeout(() => {
      try {
        const out: Partial<WorkbenchState> = {};
        for (const k of PERSIST_KEYS) (out as Record<string, unknown>)[k] = state[k];
        localStorage.setItem(STORAGE_KEY, JSON.stringify(out));
      } catch {
        /* storage full or blocked: settings simply do not persist */
      }
    }, 250);
    return () => clearTimeout(id);
  }, [state]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('no-transition');
    if (state.theme === 'system') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', state.theme);
    const t = setTimeout(() => root.classList.remove('no-transition'), 120);
    return () => clearTimeout(t);
  }, [state.theme]);

  const value = useMemo(() => ({ state, dispatch }), [state]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWorkbench() {
  const v = useContext(Ctx);
  if (!v) throw new Error('useWorkbench outside provider');
  return v;
}

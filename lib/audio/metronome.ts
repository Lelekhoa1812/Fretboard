'use client';

import { useSyncExternalStore } from 'react';
import { markActive } from '../progress/store';
import { click, now } from './synth';
import { keepAwake } from '../device';

/**
 * A metronome that keeps time wherever you are in the app. Clicks are scheduled a little ahead on
 * the audio clock, so a busy page never makes them late.
 */
export const MIN_BPM = 30;
export const MAX_BPM = 260;

export interface Meter {
  id: string;
  beats: number;
  /** Beats after the first that carry a lighter accent, counted from 0. */
  accents: number[];
  /** Clicks per beat that suit it: the dotted beat of 6/8 divides in three. */
  sub: number;
}
export const METERS: Meter[] = [
  { id: '2/4', beats: 2, accents: [], sub: 1 },
  { id: '3/4', beats: 3, accents: [], sub: 1 },
  { id: '4/4', beats: 4, accents: [], sub: 1 },
  { id: '5/4', beats: 5, accents: [3], sub: 1 },
  { id: '6/8', beats: 2, accents: [], sub: 3 },
  { id: '7/8', beats: 7, accents: [2, 4], sub: 1 },
];
export const SUBDIVISIONS: Array<[number, string]> = [[1, 'Beat only'], [2, 'Eighths (2)'], [3, 'Triplets (3)'], [4, 'Sixteenths (4)']];

export interface MetronomeSettings {
  bpm: number;
  meter: string;
  sub: number;
  /** Speed trainer: every `bars` bars the tempo rises by `step`, up to `target`. */
  trainer: boolean;
  step: number;
  bars: number;
  target: number;
}
export interface MetronomeState extends MetronomeSettings {
  running: boolean;
  /** The beat sounding now, from 0; -1 when stopped. */
  beat: number;
}

export const DEFAULTS: MetronomeSettings = { bpm: 80, meter: '4/4', sub: 1, trainer: false, step: 5, bars: 4, target: 120 };
export const clampBpm = (n: number) => Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(Number.isFinite(n) ? n : DEFAULTS.bpm)));
const meterOf = (id: string) => METERS.find((m) => m.id === id) ?? METERS[2];

/** Settings from storage or a form, with anything out of range put right. */
export function cleanSettings(raw: Partial<MetronomeSettings> | null | undefined): MetronomeSettings {
  const r = raw ?? {};
  const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d);
  return {
    bpm: num(r.bpm, MIN_BPM, MAX_BPM, DEFAULTS.bpm),
    meter: meterOf(String(r.meter ?? '')).id,
    sub: num(r.sub, 1, 4, DEFAULTS.sub),
    trainer: r.trainer === true,
    step: num(r.step, 1, 40, DEFAULTS.step),
    bars: num(r.bars, 1, 32, DEFAULTS.bars),
    target: num(r.target, MIN_BPM, MAX_BPM, DEFAULTS.target),
  };
}

export interface Position {
  bar: number;
  beat: number;
  sub: number;
}
export type Click = 'bar' | 'beat' | 'light';

/** What sounds at this place, how long until the next click, where that is, and the tempo by then. */
export function advance(p: Position, s: MetronomeSettings): { sound: Click; wait: number; next: Position; bpm: number } {
  const m = meterOf(s.meter);
  const sound: Click = p.sub > 0 ? 'light' : p.beat === 0 ? 'bar' : m.accents.includes(p.beat) || m.beats === 2 || !m.accents.length ? 'beat' : 'light';
  const wait = 60 / s.bpm / s.sub;
  let { bar, beat, sub } = p;
  let bpm = s.bpm;
  if (++sub >= s.sub) {
    sub = 0;
    if (++beat >= m.beats) {
      beat = 0;
      bar++;
      if (s.trainer && bar % s.bars === 0 && bpm < s.target) bpm = Math.min(s.target, bpm + s.step);
    }
  }
  return { sound, wait, next: { bar, beat, sub }, bpm };
}

/** Tempo from taps: the average gap of the latest few, forgetting anything before a pause of two seconds. */
export function tempoFromTaps(taps: number[]): number | null {
  let from = taps.length - 1;
  while (from > 0 && taps[from] - taps[from - 1] <= 2000 && taps.length - from < 6) from--;
  const run = taps.slice(from);
  if (run.length < 2) return null;
  return clampBpm(60_000 / ((run[run.length - 1] - run[0]) / (run.length - 1)));
}

// ---- The one running metronome ----------------------------------------------------------------

const KEY = 'fretboard.metronome.v1';
const OFF: MetronomeState = { ...DEFAULTS, running: false, beat: -1 };
let state: MetronomeState = OFF;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    state = { ...cleanSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null')), running: false, beat: -1 };
  } catch {
    /* nothing kept */
  }
}

let timer: ReturnType<typeof setInterval> | undefined;
let letSleep = () => {};
let place: Position = { bar: 0, beat: 0, sub: 0 };
let nextAt = 0;
const pending = new Set<ReturnType<typeof setTimeout>>();

function schedule() {
  const t = now();
  // A hidden tab's timers run about once a second, so it books further ahead.
  const ahead = document.hidden ? 1.6 : 0.15;
  // After the page was frozen (a sleeping laptop), carry on from now rather than catching up all at once.
  if (nextAt < t - 0.2) nextAt = t + 0.05;
  while (nextAt < t + ahead) {
    const a = advance(place, state);
    click(nextAt, a.sound === 'bar', a.sound === 'light' ? 0.45 : 1);
    if (place.sub === 0) {
      const beat = place.beat;
      const id = setTimeout(() => {
        pending.delete(id);
        if (!state.running) return;
        if (beat === 0) markActive(); // playing along counts as practice
        state = { ...state, beat };
        emit();
      }, Math.max(0, (nextAt - t) * 1000));
      pending.add(id);
    }
    nextAt += a.wait;
    place = a.next;
    if (a.bpm !== state.bpm) {
      state = { ...state, bpm: a.bpm };
      emit();
    }
  }
}

export function startMetronome() {
  load();
  if (state.running) return;
  state = { ...state, running: true, beat: -1 };
  place = { bar: 0, beat: 0, sub: 0 };
  nextAt = now() + 0.08;
  markActive();
  schedule();
  timer = setInterval(schedule, 40);
  letSleep();
  letSleep = keepAwake();
  emit();
}

export function stopMetronome() {
  letSleep();
  clearInterval(timer);
  pending.forEach(clearTimeout);
  pending.clear();
  state = { ...state, running: false, beat: -1 };
  emit();
}

export function setMetronome(patch: Partial<MetronomeSettings>) {
  load();
  const next = cleanSettings({ ...state, ...patch });
  // A new meter starts its bar again; the other settings change under the running beat.
  if (next.meter !== state.meter || next.sub !== state.sub) place = { bar: place.bar, beat: 0, sub: 0 };
  state = { ...state, ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* kept for this visit only */
  }
  emit();
}

export const getMetronome = () => {
  load();
  return state;
};
export const useMetronome = (): MetronomeState =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getMetronome,
    () => OFF,
  );

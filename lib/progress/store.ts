'use client';

import { useSyncExternalStore } from 'react';
import { getMastery, masterySummary } from './mastery';
import { getLearned, reviewSummary } from './learned';
import { INSTRUMENT_BY_ID, getTuning } from '../theory/instruments';
import { parseNote, pc } from '../theory/notes';

/**
 * Practice history kept on this device. Everything shown in the Practice tab
 * (minutes, streak, milestones) is derived from these records, never invented.
 */

export type PracticeEvent =
  | { type: 'explore'; view: string; focus: string; rootPc?: number }
  | { type: 'play'; focus: string; rootPc?: number }
  | { type: 'heard'; chord: string; confidence: number }
  | { type: 'tuned'; note: string }
  | { type: 'coach'; chars: number }
  | { type: 'plan_item'; plan: string; item: string; done: boolean }
  | { type: 'lesson'; title: string; level: string; unit?: string }
  | { type: 'changes'; pair: string; count: number }
  | { type: 'session'; title: string; minutes: number; blocks: number; finished: number };

export type LoggedEvent = PracticeEvent & { t: number };

export interface PlanItem {
  title: string;
  minutes: number;
  detail: string;
  show?: { chord?: string; root?: string; scale?: string };
}
export interface Plan {
  id: string;
  title: string;
  goal: string;
  minutesPerDay: number;
  createdAt: number;
  days: { label: string; focus: string; items: PlanItem[] }[];
  done: Record<string, number>; // "dayIndex:itemIndex" -> completedAt
}

export interface ProgressData {
  version: 1;
  level: 'beginner' | 'intermediate' | 'advanced' | 'expert' | null;
  events: LoggedEvent[];
  /** Engaged minutes per local day, "YYYY-MM-DD" -> minutes. */
  minutes: Record<string, number>;
  plan: Plan | null;
}

const KEY = 'fretboard.progress.v1';
const EMPTY: ProgressData = { version: 1, level: null, events: [], minutes: {}, plan: null };

const obj = (v: unknown): v is Record<string, any> => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v: unknown): any[] => (Array.isArray(v) ? v : []);

/**
 * What was saved, kept only where it has the shape the screens read. A restored or hand-edited file
 * can hold anything, and one wrong value here would stop the whole app from opening.
 */
export function cleanProgress(raw: unknown): ProgressData {
  if (!obj(raw)) return EMPTY;
  const plan = raw.plan;
  const days = obj(plan) && typeof plan.title === 'string'
    ? list(plan.days).filter(obj).map((d) => ({ ...d, items: list(d.items).filter((i) => obj(i) && typeof i.title === 'string' && Number.isFinite(i.minutes)) }))
    : [];
  return {
    version: 1,
    level: ['beginner', 'intermediate', 'advanced', 'expert'].includes(raw.level) ? raw.level : null,
    events: list(raw.events).filter((e) => obj(e) && typeof e.type === 'string' && Number.isFinite(e.t)) as LoggedEvent[],
    minutes: Object.fromEntries(Object.entries(obj(raw.minutes) ? raw.minutes : {}).filter(([, m]) => Number.isFinite(m))) as Record<string, number>,
    plan: days.length ? ({ ...plan, days, done: obj(plan.done) ? plan.done : {} } as Plan) : null,
  };
}

let data: ProgressData = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) data = cleanProgress(JSON.parse(raw));
  } catch {
    data = EMPTY;
  }
}

function commit(next: ProgressData) {
  data = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: progress lives for this session only */
  }
  listeners.forEach((l) => l());
}

export function subscribe(l: () => void) {
  load();
  listeners.add(l);
  return () => listeners.delete(l);
}

export function getProgress(): ProgressData {
  load();
  return data;
}

export function useProgress(): ProgressData {
  return useSyncExternalStore(subscribe, getProgress, () => EMPTY);
}

export const dayKey = (t: number | Date = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function logEvent(e: PracticeEvent) {
  load();
  const last = data.events[data.events.length - 1];
  // Collapse identical consecutive explore events.
  if (last && e.type === 'explore' && last.type === 'explore' && last.focus === e.focus) return;
  markActive();
  commit({ ...data, events: [...data.events, { ...e, t: Date.now() }].slice(-3000) });
}

let lastActive = 0;
export function markActive() {
  lastActive = Date.now();
}

/** Called every 30 s: credits half a minute if the user did something in the last two minutes. */
export function tickEngagement(now = Date.now()) {
  load();
  if (now - lastActive > 120_000 || (typeof document !== 'undefined' && document.hidden)) return;
  const k = dayKey(now);
  commit({ ...data, minutes: { ...data.minutes, [k]: Math.round(((data.minutes[k] ?? 0) + 0.5) * 10) / 10 } });
}

export function setLevel(level: ProgressData['level']) {
  load();
  commit({ ...data, level });
}

/**
 * Saves a coach plan and returns the plan it replaced, for Undo. Saving the same
 * plan again (a regenerated answer, a re-applied tool result) keeps the ticks.
 */
export function savePlan(plan: Omit<Plan, 'id' | 'createdAt' | 'done'>): Plan | null {
  load();
  const prev = data.plan;
  if (prev && prev.title === plan.title && prev.goal === plan.goal && prev.days.length === plan.days.length) return prev;
  commit({ ...data, plan: { ...plan, id: `p${Date.now()}`, createdAt: Date.now(), done: {} } });
  return prev;
}

export function restorePlan(plan: Plan | null) {
  load();
  commit({ ...data, plan });
}

export function clearPlan() {
  load();
  commit({ ...data, plan: null });
}

export function togglePlanItem(day: number, item: number) {
  load();
  if (!data.plan) return;
  const key = `${day}:${item}`;
  const done = { ...data.plan.done };
  const isDone = !done[key];
  if (isDone) done[key] = Date.now();
  else delete done[key];
  const it = data.plan.days[day]?.items[item];
  commit({
    ...data,
    plan: { ...data.plan, done },
    events: [...data.events, { type: 'plan_item' as const, plan: data.plan.title, item: it?.title ?? key, done: isDone, t: Date.now() }].slice(-3000),
  });
  markActive();
}

export function resetProgress() {
  commit(EMPTY);
}

// ---------------------------------------------------------------------------
// Derived figures
// ---------------------------------------------------------------------------

export function activeDays(p: ProgressData): Set<string> {
  const days = new Set<string>();
  for (const e of p.events) days.add(dayKey(e.t));
  for (const [k, m] of Object.entries(p.minutes)) if (m > 0) days.add(k);
  return days;
}

export function streak(p: ProgressData, today = new Date()): number {
  const days = activeDays(p);
  let n = 0;
  const d = new Date(today);
  // A streak survives until the end of today even if today is not yet active.
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export function minutesInLastDays(p: ProgressData, n: number, today = new Date()): number {
  let total = 0;
  const d = new Date(today);
  for (let i = 0; i < n; i++) {
    total += p.minutes[dayKey(d)] ?? 0;
    d.setDate(d.getDate() - 1);
  }
  return Math.round(total);
}

export interface Milestone {
  id: string;
  title: string;
  detail: string;
  achieved: boolean;
  progress?: [number, number];
}

/** Instruments whose chords the microphone can name: the rest (bass, bowed strings) play one or two notes at a time. */
export function namesChords(instrument: string): boolean {
  const inst = INSTRUMENT_BY_ID.get(instrument as never);
  return !!inst && (inst.family === 'keyboard' || instrument === 'guitar' || instrument === 'ukulele');
}

export function milestones(p: ProgressData, instrument = 'guitar'): Milestone[] {
  const ev = p.events;
  const roots = new Set(
    ev.flatMap((e) => ((e.type === 'explore' || e.type === 'play') && e.rootPc !== undefined ? [e.rootPc] : [])),
  );
  const views = new Set(ev.filter((e): e is LoggedEvent & { type: 'explore' } => e.type === 'explore').map((e) => e.view));
  const heard = ev.filter((e) => e.type === 'heard').length;
  const asked = ev.filter((e) => e.type === 'coach').length;
  const totalMin = Object.values(p.minutes).reduce((a, b) => a + b, 0);
  const s = streak(p);
  const planItems = p.plan ? p.plan.days.reduce((a, d) => a + d.items.length, 0) : 0;
  const planDone = p.plan ? Object.keys(p.plan.done).length : 0;
  const m = (id: string, title: string, detail: string, have: number, need: number): Milestone => ({
    id,
    title,
    detail,
    achieved: have >= need,
    progress: [Math.min(have, need), need],
  });
  return [
    m('views', 'Round the instrument', 'Use chords, scales, keys and notes', views.size, 4),
    m('roots', 'Every key', 'Explore something on all twelve roots', roots.size, 12),
    namesChords(instrument)
      ? m('heard', 'Heard and named', 'Let the microphone name 10 chords you played', heard, 10)
      : (() => {
          // Every open string held in tune on the tuner (a 'tuned' event names the note it heard).
          const open = new Set(getTuning(instrument, 'standard').strings.map((x) => x % 12));
          const tuned = new Set(
            ev.flatMap((e) => {
              if (e.type !== 'tuned') return [];
              const n = parseNote(e.note);
              return n && open.has(pc(n)) ? [pc(n)] : [];
            }),
          );
          return m('tuned', 'In tune', `Hold each of your ${open.size} open strings in tune on the tuner`, tuned.size, open.size);
        })(),
    m('coach', 'In conversation', 'Ask the coach 10 questions', asked, 10),
    m('streak3', 'Three days running', 'Practise three days in a row', s, 3),
    m('streak7', 'A full week', 'Practise seven days in a row', s, 7),
    m('hour', 'First hour', 'Spend 60 engaged minutes in Fretboard', Math.floor(totalMin), 60),
    m('plan', 'Plan complete', 'Finish every item in a practice plan', planItems ? planDone : 0, planItems || 1),
  ];
}

/** Best one-minute-changes score per chord pair, e.g. { "G–Em": 32 }. */
export function bestChanges(p: ProgressData): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of p.events) if (e.type === 'changes') out[e.pair] = Math.max(out[e.pair] ?? 0, e.count);
  return out;
}

/** Compact summary sent to the coach. */
export function coachSummary(p: ProgressData) {
  const recent = [...p.events]
    .reverse()
    .filter((e) => e.type !== 'coach')
    .slice(0, 6)
    .map((e) => ('focus' in e ? e.focus : e.type === 'heard' ? `heard ${e.chord}` : e.type === 'plan_item' ? `${e.done ? 'did' : 'undid'} ${e.item}` : e.type === 'lesson' ? `finished lesson ${e.title}` : e.type === 'changes' ? `${e.count} changes a minute, ${e.pair}` : e.type === 'session' ? `practised ${e.minutes} min (${e.title}, ${e.finished}/${e.blocks} blocks)` : e.type))
    .map((s) => s.slice(0, 80));
  return {
    level: p.level ?? undefined,
    streakDays: streak(p),
    minutesThisWeek: minutesInLastDays(p, 7),
    recent,
    activePlan: p.plan ? `${p.plan.title} (${Object.keys(p.plan.done).length}/${p.plan.days.reduce((a, d) => a + d.items.length, 0)} done)` : undefined,
    skills: masterySummary(getMastery()),
    reviews: reviewSummary(getLearned()),
    lessons: [...new Set(p.events.flatMap((e) => (e.type === 'lesson' && e.unit ? [e.unit] : [])))].slice(-40),
    changes: (() => {
      const best = bestChanges(p);
      const last: Record<string, number> = {};
      for (const e of p.events) if (e.type === 'changes') last[e.pair] = e.count;
      return Object.keys(best).slice(-8).map((k) => `${k}: best ${best[k]}, last ${last[k]} a minute`);
    })(),
  };
}

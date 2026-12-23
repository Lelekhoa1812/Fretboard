'use client';

import { useSyncExternalStore } from 'react';

/**
 * What the learner has shown they know, kept on this device. Every number is
 * the count of quiz answers graded by the theory engine; nothing is inferred
 * by the model. The user can see it and reset it in the Practice tab.
 */

export interface SkillRecord {
  label: string;
  seen: number;
  right: number;
  /** Consecutive correct answers; sets how long until the next review. */
  streak: number;
  lastAt: number;
  dueAt: number;
}

export interface MasteryData {
  version: 1;
  skills: Record<string, SkillRecord>;
}

const KEY = 'fretboard.mastery.v1';
const EMPTY: MasteryData = { version: 1, skills: {} };
const DAY = 86_400_000;
/** Spacing after a correct answer, by streak: 1, 3, 7, 14, 30 days. A miss is due again in ten minutes. */
const SPACING = [1, 3, 7, 14, 30].map((d) => d * DAY);
const RETRY = 10 * 60_000;

/** Only whole skill records are kept: one damaged entry must not stop the Practice tab from opening. */
export function cleanMastery(raw: unknown): MasteryData {
  const skills = (raw as { skills?: unknown } | null)?.skills;
  if (!skills || typeof skills !== 'object' || Array.isArray(skills)) return EMPTY;
  const whole = (r: any) => !!r && typeof r.label === 'string' && [r.seen, r.right, r.streak, r.lastAt, r.dueAt].every(Number.isFinite);
  return { version: 1, skills: Object.fromEntries(Object.entries(skills).filter(([, r]) => whole(r))) as Record<string, SkillRecord> };
}

let data: MasteryData = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    data = cleanMastery(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    data = EMPTY;
  }
}

function commit(next: MasteryData) {
  data = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* kept for this session only */
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  load();
  listeners.add(l);
  return () => listeners.delete(l);
};

export const getMastery = (): MasteryData => {
  load();
  return data;
};

export const useMastery = (): MasteryData => useSyncExternalStore(subscribe, getMastery, () => EMPTY);

/** Pure: the record after one graded answer. */
export function applyAnswer(prev: SkillRecord | undefined, label: string, correct: boolean, now: number): SkillRecord {
  const streak = correct ? (prev?.streak ?? 0) + 1 : 0;
  return {
    label,
    seen: (prev?.seen ?? 0) + 1,
    right: (prev?.right ?? 0) + (correct ? 1 : 0),
    streak,
    lastAt: now,
    dueAt: now + (correct ? SPACING[Math.min(streak, SPACING.length) - 1] : RETRY),
  };
}

export function recordAnswers(answers: Array<{ skill: string; label: string; correct: boolean }>, now = Date.now()) {
  load();
  const skills = { ...data.skills };
  for (const a of answers) skills[a.skill] = applyAnswer(skills[a.skill], a.label, a.correct, now);
  commit({ ...data, skills });
}

export function resetMastery() {
  load();
  commit(EMPTY);
}

export const accuracy = (s: SkillRecord) => (s.seen ? s.right / s.seen : 0);
export const isDue = (s: SkillRecord, now = Date.now()) => s.dueAt <= now;

/** Each place on a neck is a skill of its own in the find-the-note game; there are dozens, so they are counted together rather than listed. */
const isPlace = (skill: string) => skill.startsWith('find:');

/** How the find-the-note game stands on one instrument. */
export function placesKnown(m: MasteryData, instrument: string, now = Date.now()): { seen: number; right: number; due: number } {
  const all = Object.entries(m.skills).filter(([k]) => k.startsWith(`find:${instrument}:`));
  return all.reduce((t, [, s]) => ({ seen: t.seen + s.seen, right: t.right + s.right, due: t.due + (isDue(s, now) ? 1 : 0) }), { seen: 0, right: 0, due: 0 });
}

/** Skills ordered for review: due first, then lowest accuracy, then least recently seen. */
export function reviewOrder(m: MasteryData, now = Date.now()): Array<[string, SkillRecord]> {
  return Object.entries(m.skills).filter(([k]) => !isPlace(k)).sort(([, a], [, b]) => Number(isDue(b, now)) - Number(isDue(a, now)) || accuracy(a) - accuracy(b) || a.lastAt - b.lastAt);
}

/** A few short lines the coach can use to aim practice. Only skills that need attention. */
export function masterySummary(m: MasteryData, now = Date.now()): string[] {
  const places = [...new Set(Object.keys(m.skills).filter(isPlace).map((k) => k.split(':')[1]))].map((i) => {
    const p = placesKnown(m, i, now);
    return `Finding notes on the ${i} (game): ${Math.round((p.right / p.seen) * 100)}% of ${p.seen}`;
  });
  return reviewOrder(m, now)
    .filter(([, s]) => isDue(s, now) || accuracy(s) < 0.75)
    .slice(0, 5)
    .map(([, s]) => `${s.label}: ${Math.round(accuracy(s) * 100)}% of ${s.seen}${isDue(s, now) ? ', due for review' : ''}`)
    .concat(places.slice(0, 2));
}

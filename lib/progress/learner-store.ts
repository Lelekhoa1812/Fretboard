'use client';

import { useSyncExternalStore } from 'react';
import { EMPTY_LEARNER, learnerForCoach, mergeLearner, type Learner, type LearnerPatch } from '../coach/learner';

/** The learner profile on this device. Cleared with "Clear what the coach knows" (or by clearing site data). */
const KEY = 'fretboard.learner.v1';

let data: Learner = EMPTY_LEARNER;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Learner>;
      data = { ...EMPTY_LEARNER, ...p, struggles: Array.isArray(p.struggles) ? p.struggles : [], preferences: Array.isArray(p.preferences) ? p.preferences : [] };
    }
  } catch {
    data = EMPTY_LEARNER;
  }
}

function commit(next: Learner) {
  data = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: the profile lives for this session only */
  }
  listeners.forEach((l) => l());
}

export function getLearner(): Learner {
  load();
  return data;
}

export function rememberLearner(patch: LearnerPatch) {
  load();
  commit(mergeLearner(data, patch));
}

export function forgetLearner() {
  load();
  commit(EMPTY_LEARNER);
}

export function coachLearner() {
  return learnerForCoach(getLearner());
}

export function useLearner(): Learner {
  return useSyncExternalStore(
    (l) => {
      load();
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getLearner,
    () => EMPTY_LEARNER,
  );
}

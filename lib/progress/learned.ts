'use client';

import { useSyncExternalStore } from 'react';

/**
 * Lessons the learner has marked learned, kept on this device. Marking one starts its spaced review:
 * it comes back after 1 day, then 3, 7, 14 and 30 days while the learner still has it, and the next day
 * after a miss. Unlike the quiz skills, these are the learner's own word: the app cannot grade them.
 */

export interface LearnedItem {
  id: string;
  title: string;
  learnedAt: number;
  /** Reviews still remembered in a row; sets the gap to the next review. */
  streak: number;
  lastAt: number;
  dueAt: number;
}

export interface LearnedData {
  version: 1;
  items: Record<string, LearnedItem>;
}

const KEY = 'fretboard.learned.v1';
const EMPTY: LearnedData = { version: 1, items: {} };
const DAY = 86_400_000;
/** Days until the next review, by streak: 1, 3, 7, 14, 30. */
const GAPS_DAYS = [1, 3, 7, 14, 30];

export function reviewGap(streak: number): number {
  return GAPS_DAYS[Math.min(Math.max(streak, 1), GAPS_DAYS.length) - 1] * DAY;
}

/** Pure: the record once the learner marks a lesson learned. */
export function markLearnedItem(id: string, title: string, now: number): LearnedItem {
  return { id, title, learnedAt: now, streak: 1, lastAt: now, dueAt: now + reviewGap(1) };
}

/** Pure: the record after a review. Still remembered lengthens the gap; a miss brings it back tomorrow. */
export function reviewLearnedItem(prev: LearnedItem, stillGotIt: boolean, now: number): LearnedItem {
  const streak = stillGotIt ? prev.streak + 1 : 0;
  return { ...prev, streak, lastAt: now, dueAt: now + (stillGotIt ? reviewGap(streak) : DAY) };
}

export const isReviewDue = (item: LearnedItem, now = Date.now()) => item.dueAt <= now;

/** Pure: the items due for review, most overdue first. */
export function dueReviews(data: LearnedData, now = Date.now()): LearnedItem[] {
  return Object.values(data.items)
    .filter((i) => isReviewDue(i, now))
    .sort((a, b) => a.dueAt - b.dueAt);
}

let data: LearnedData = EMPTY;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (raw && typeof raw === 'object' && raw.items && typeof raw.items === 'object') data = { version: 1, items: raw.items };
  } catch {
    data = EMPTY;
  }
}

function commit(next: LearnedData) {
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

export const getLearned = (): LearnedData => {
  load();
  return data;
};

export const useLearned = (): LearnedData => useSyncExternalStore(subscribe, getLearned, () => EMPTY);

export function markLearned(id: string, title: string, now = Date.now()) {
  load();
  commit({ ...data, items: { ...data.items, [id]: markLearnedItem(id, title, now) } });
}

export function reviewLearned(id: string, stillGotIt: boolean, now = Date.now()) {
  load();
  const prev = data.items[id];
  if (!prev) return;
  commit({ ...data, items: { ...data.items, [id]: reviewLearnedItem(prev, stillGotIt, now) } });
}

export function forgetLearned(id: string) {
  load();
  const items = { ...data.items };
  delete items[id];
  commit({ ...data, items });
}

/** Lines for the coach: the lessons whose review is due now, most overdue first. */
export function reviewSummary(data: LearnedData, now = Date.now(), max = 5): string[] {
  return dueReviews(data, now)
    .slice(0, max)
    .map((i) => `${i.title}: review due, marked learned by the learner`);
}

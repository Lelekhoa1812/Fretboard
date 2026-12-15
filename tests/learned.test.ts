import { describe, expect, it } from 'vitest';
import { dueReviews, markLearnedItem, reviewGap, reviewLearnedItem, reviewSummary } from '@/lib/progress/learned';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 15, 9);

describe('marking a lesson learned starts its spaced review', () => {
  it('is due again the next day', () => {
    const item = markLearnedItem('b2-first-chords', 'First open chords', NOW);
    expect(item).toMatchObject({ streak: 1, learnedAt: NOW, dueAt: NOW + DAY });
  });
});

describe('a review lengthens the gap while the learner still has it', () => {
  it('goes 1, 3, 7, 14 and then 30 days, and stays at 30', () => {
    let item = markLearnedItem('u', 'Unit', NOW);
    const gaps: number[] = [];
    let t = NOW;
    for (let i = 0; i < 6; i++) {
      t = item.dueAt;
      item = reviewLearnedItem(item, true, t);
      gaps.push((item.dueAt - t) / DAY);
    }
    expect(gaps).toEqual([3, 7, 14, 30, 30, 30]);
    expect(reviewGap(0)).toBe(DAY);
    expect(reviewGap(99)).toBe(30 * DAY);
  });

  it('a miss resets the streak and brings the item back the next day', () => {
    let item = markLearnedItem('u', 'Unit', NOW);
    item = reviewLearnedItem(item, true, item.dueAt);
    item = reviewLearnedItem(item, true, item.dueAt);
    const t = item.dueAt;
    item = reviewLearnedItem(item, false, t);
    expect(item).toMatchObject({ streak: 0, dueAt: t + DAY });
    item = reviewLearnedItem(item, true, item.dueAt);
    expect(item.streak).toBe(1);
  });
});

describe('due reviews', () => {
  it('lists only items whose review has come, most overdue first', () => {
    const a = { ...markLearnedItem('a', 'A', NOW), dueAt: NOW - 2 * DAY };
    const b = { ...markLearnedItem('b', 'B', NOW), dueAt: NOW - DAY };
    const c = { ...markLearnedItem('c', 'C', NOW), dueAt: NOW + DAY };
    const due = dueReviews({ version: 1, items: { a, b, c } }, NOW);
    expect(due.map((i) => i.id)).toEqual(['a', 'b']);
  });

  it('is empty when nothing is learned yet', () => {
    expect(dueReviews({ version: 1, items: {} }, NOW)).toEqual([]);
  });
});

describe('the review summary the coach sees', () => {
  it('names only the lessons due now, and stays short', () => {
    const items: Record<string, ReturnType<typeof markLearnedItem>> = {};
    for (let i = 0; i < 7; i++) items[`u${i}`] = { ...markLearnedItem(`u${i}`, `Unit ${i}`, NOW), dueAt: NOW - (i + 1) * DAY };
    items.later = { ...markLearnedItem('later', 'Later', NOW), dueAt: NOW + DAY };
    const lines = reviewSummary({ version: 1, items }, NOW);
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe('Unit 6: review due, marked learned by the learner');
    expect(lines.some((l) => l.startsWith('Later'))).toBe(false);
  });

  it('is empty when nothing is due', () => {
    expect(reviewSummary({ version: 1, items: {} }, NOW)).toEqual([]);
  });
});

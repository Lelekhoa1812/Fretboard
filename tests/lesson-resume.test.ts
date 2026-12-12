import { beforeEach, describe, expect, it } from 'vitest';
import { keepOpenLesson, lessonFinished, readOpenLesson } from '@/lib/lessons/current';

beforeEach(() => {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: Storage }).localStorage = {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0,
  } as Storage;
});

describe('a lesson left part-way', () => {
  it('is kept with its step and read back', () => {
    keepOpenLesson({ title: 'Your first chords', unit: 'b2', step: 2, steps: 5 });
    expect(readOpenLesson()).toEqual({ title: 'Your first chords', unit: 'b2', step: 2, steps: 5 });
    expect(lessonFinished('Your first chords')).toBe(false);
  });

  it('is no longer offered once finished, and its card knows it was finished', () => {
    keepOpenLesson({ title: 'Your first chords', step: 4, steps: 5 }, true);
    expect(readOpenLesson()).toBeNull();
    expect(lessonFinished('Your first chords')).toBe(true);
    expect(lessonFinished('Another lesson')).toBe(false);
  });

  it('ignores a step outside the lesson or a damaged record', () => {
    keepOpenLesson({ title: 'X', step: 5, steps: 5 });
    expect(readOpenLesson()).toBeNull();
    localStorage.setItem('fretboard.lesson.open', '{not json');
    expect(readOpenLesson()).toBeNull();
  });
});

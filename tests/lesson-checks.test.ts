import { describe, expect, it } from 'vitest';
import { generateQuiz } from '@/lib/quiz/generate';

/** A seeded generator, so a run of questions is the same each time. */
function seeded(seed: number) {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648;
    return x / 2147483648;
  };
}

describe('a lesson step’s check asks about the part of the neck the step teaches', () => {
  it('keeps neck questions on the named strings and frets', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const q = generateQuiz({ topic: 'neck_notes', count: 8, level: 'easy', instrument: 'guitar', strings: [6, 5], maxFret: 5, rng: seeded(seed) });
      for (const item of q.items) {
        const m = /string (\d) \(.+?\) at fret (\d+)/.exec(item.prompt)!;
        expect(['6', '5']).toContain(m[1]);
        expect(Number(m[2])).toBeGreaterThanOrEqual(1);
        expect(Number(m[2])).toBeLessThanOrEqual(5);
      }
    }
  });

  it('asks to find notes that lie within the frets on the named strings', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const q = generateQuiz({ topic: 'find_on_string', count: 8, level: 'easy', instrument: 'guitar', strings: [6], maxFret: 5, rng: seeded(seed) });
      for (const item of q.items) {
        expect(item.prompt).toMatch(/on string 6 \(E\)/);
        expect(Number(item.answer)).toBeLessThanOrEqual(5);
      }
    }
  });

  it('uses the whole neck for the level when the step names no part of it', () => {
    const strings = new Set<string>();
    for (let seed = 1; seed <= 40; seed++) {
      for (const item of generateQuiz({ topic: 'neck_notes', count: 8, level: 'easy', instrument: 'guitar', rng: seeded(seed) }).items) {
        strings.add(/string (\d)/.exec(item.prompt)![1]);
      }
    }
    expect(strings.size).toBe(6);
  });

  it('ignores string numbers the instrument does not have', () => {
    const q = generateQuiz({ topic: 'neck_notes', count: 6, level: 'easy', instrument: 'violin', strings: [6, 1], maxFret: 4, rng: seeded(7) });
    for (const item of q.items) expect(item.prompt).toMatch(/string 1 \(E\)/);
  });
});

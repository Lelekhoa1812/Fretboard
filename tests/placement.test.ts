import { describe, expect, it } from 'vitest';
import { placeLevel, placementQuiz } from '@/lib/quiz/placement';

const asked = { easy: 3, medium: 3, hard: 3 };
describe('placement', () => {
  it('builds a nine-question quiz across three tiers', () => {
    const p = placementQuiz({ instrument: 'guitar', tuning: 'standard' });
    expect(p.quiz.items).toHaveLength(9);
    expect(p.tiers.filter((t) => t === 'hard')).toHaveLength(3);
    expect(new Set(p.quiz.items.map((i) => i.id)).size).toBe(9);
  });
  it('places a new player as a beginner', () => {
    expect(placeLevel(0, { easy: 1, medium: 0, hard: 0 }, asked).level).toBe('beginner');
    expect(placeLevel(0, { easy: 3, medium: 1, hard: 0 }, asked).level).toBe('intermediate'); // theory ahead lifts one level
  });
  it('confirms playing when theory matches', () => {
    expect(placeLevel(2, { easy: 3, medium: 3, hard: 1 }, asked).level).toBe('advanced');
    expect(placeLevel(3, { easy: 3, medium: 3, hard: 3 }, asked).level).toBe('expert');
  });
  it('holds back one level when theory lags, never more', () => {
    expect(placeLevel(3, { easy: 0, medium: 0, hard: 0 }, asked).level).toBe('advanced');
    expect(placeLevel(2, { easy: 3, medium: 1, hard: 0 }, asked).level).toBe('intermediate');
  });
  it('lets theory lift only a beginner', () => {
    expect(placeLevel(1, { easy: 3, medium: 3, hard: 3 }, asked).level).toBe('intermediate');
    expect(placeLevel(2, { easy: 3, medium: 3, hard: 2 }, asked)).toMatchObject({ level: 'advanced', why: expect.stringContaining('move quickly') });
  });
});

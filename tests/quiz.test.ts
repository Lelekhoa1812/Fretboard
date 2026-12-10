import { describe, expect, it } from 'vitest';
import { QUIZ_TOPICS, generateQuiz, seeded, type QuizLevel } from '@/lib/quiz/generate';
import { getTuning } from '@/lib/theory/instruments';
import { mod12, parseNote, pc } from '@/lib/theory/notes';

const LEVELS: QuizLevel[] = ['easy', 'medium', 'hard'];

describe('quiz generator', () => {
  it('always produces answerable questions: answer present, options distinct, 3–4 choices', () => {
    for (const topic of QUIZ_TOPICS)
      for (const level of LEVELS)
        for (let seed = 1; seed <= 40; seed++)
          for (const accidentals of ['flats', 'sharps'] as const) {
            const quiz = generateQuiz({ topic, level, count: 6, accidentals, rng: seeded(seed) });
            expect(quiz.items.length).toBeGreaterThan(0);
            for (const it of quiz.items) {
              expect(it.options).toContain(it.answer);
              expect(new Set(it.options).size).toBe(it.options.length);
              expect(it.options.length).toBeGreaterThanOrEqual(3);
              expect(it.options.length).toBeLessThanOrEqual(4);
              expect(it.explain.length).toBeGreaterThan(10);
            }
          }
  });

  it('is reproducible for a seed', () => {
    const a = generateQuiz({ topic: 'mixed', rng: seeded(7) });
    const b = generateQuiz({ topic: 'mixed', rng: seeded(7) });
    expect(a).toEqual(b);
  });

  it('neck questions are right for the instrument and tuning', () => {
    const tuning = getTuning('guitar', 'dropD');
    for (let seed = 1; seed <= 60; seed++) {
      const q = generateQuiz({ topic: 'neck_notes', tuning: 'dropD', count: 4, rng: seeded(seed), accidentals: 'sharps' });
      for (const it of q.items) {
        const m = /string (\d) .* at fret (\d+)\?/.exec(it.prompt)!;
        const s = tuning.strings.length - Number(m[1]);
        expect(pc(parseNote(it.answer)!)).toBe(mod12(tuning.strings[s] + Number(m[2])));
      }
    }
  });

  it('find-on-string answers land on the named note', () => {
    const tuning = getTuning('ukulele', 'standard');
    for (let seed = 1; seed <= 60; seed++) {
      const q = generateQuiz({ topic: 'find_on_string', instrument: 'ukulele', rng: seeded(seed), count: 4 });
      for (const it of q.items) {
        const m = /Where is (\S+) on string (\d)/.exec(it.prompt)!;
        const s = tuning.strings.length - Number(m[2]);
        expect(mod12(tuning.strings[s] + Number(it.answer))).toBe(pc(parseNote(m[1])!));
      }
    }
  });

  it('spells chords and scales correctly (F♯ major has E♯)', () => {
    const q = generateQuiz({ topic: 'scale_degrees', level: 'easy', rootPc: 6, accidentals: 'sharps', rng: seeded(3), count: 8 });
    const seventh = q.items.find((i) => i.prompt.includes('7th') && i.prompt.includes('F♯ major'));
    if (seventh) expect(seventh.answer).toBe('E♯');
    const c = generateQuiz({ topic: 'chord_spelling', level: 'easy', rootPc: 9, rng: seeded(5), count: 8 });
    const am = c.items.find((i) => i.prompt === 'Which notes spell Am?');
    if (am) expect(am.answer).toBe('A · C · E');
  });

  it('names intervals by spelling', () => {
    const q = generateQuiz({ topic: 'intervals', level: 'hard', count: 8, rng: seeded(11) });
    for (const it of q.items) expect(it.options.every((o) => /(unison|second|third|fourth|fifth|sixth|seventh)$/.test(o))).toBe(true);
  });
});

import { applyAnswer, masterySummary, reviewOrder } from '@/lib/progress/mastery';

describe('mastery model', () => {
  const t = 1_000_000_000_000;
  it('spaces reviews out as a skill is answered correctly, and resets on a miss', () => {
    let r = applyAnswer(undefined, 'Interval: minor third', true, t);
    expect(r.dueAt - t).toBe(86_400_000);
    r = applyAnswer(r, 'Interval: minor third', true, t);
    expect(r.dueAt - t).toBe(3 * 86_400_000);
    r = applyAnswer(r, 'Interval: minor third', false, t);
    expect(r).toMatchObject({ streak: 0, seen: 3, right: 2 });
    expect(r.dueAt - t).toBe(600_000);
  });

  it('orders review by due then accuracy and summarises only what needs attention', () => {
    const m = {
      version: 1 as const,
      skills: {
        strong: { label: 'Strong', seen: 10, right: 10, streak: 5, lastAt: t, dueAt: t + 1e9 },
        weak: { label: 'Weak', seen: 5, right: 1, streak: 0, lastAt: t, dueAt: t + 1e9 },
        due: { label: 'Due', seen: 4, right: 4, streak: 2, lastAt: t - 5e8, dueAt: t - 1 },
      },
    };
    expect(reviewOrder(m, t).map(([k]) => k)).toEqual(['due', 'weak', 'strong']);
    expect(masterySummary(m, t)).toEqual(['Due: 100% of 4, due for review', 'Weak: 20% of 5']);
  });
});

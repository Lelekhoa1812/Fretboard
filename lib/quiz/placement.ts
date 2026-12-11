import { generateQuiz, type Quiz, type QuizLevel, type QuizTopic } from './generate';
import type { AccidentalPreference } from '../theory/notes';

/**
 * A placement check, like a teacher's first lesson: what the learner can
 * already play (their word) and what they know (graded by the app), then a
 * level. The level comes from this code, never from the model.
 */

export type Level = 'beginner' | 'intermediate' | 'advanced' | 'expert';

/** Playing milestones, each one typical of the level after it. */
export const PLAYING_STEPS = [
  { id: 'open', text: 'I can play the open chords (G, C, D, Em, Am) and change between them in time' },
  { id: 'barre', text: 'I can play barre chords (F, Bm) and a pentatonic scale' },
  { id: 'positions', text: 'I can improvise across the neck and play seventh chords in several shapes' },
  { id: 'jazz', text: 'I can comp extended chords (9ths, 13ths, altered) and solo over changes' },
] as const;

const TIERS: Array<{ tier: QuizLevel; topic: QuizTopic; count: number }> = [
  { tier: 'easy', topic: 'neck_notes', count: 1 },
  { tier: 'easy', topic: 'intervals', count: 1 },
  { tier: 'easy', topic: 'chord_spelling', count: 1 },
  { tier: 'medium', topic: 'key_chords', count: 1 },
  { tier: 'medium', topic: 'scale_degrees', count: 1 },
  { tier: 'medium', topic: 'ear_intervals', count: 1 },
  { tier: 'hard', topic: 'chord_spelling', count: 1 },
  { tier: 'hard', topic: 'key_chords', count: 1 },
  { tier: 'hard', topic: 'ear_chords', count: 1 },
];

export interface Placement {
  quiz: Quiz;
  /** The tier of each quiz item, in order. */
  tiers: QuizLevel[];
}

export function placementQuiz(opts: { instrument?: string; tuning?: string; accidentals?: AccidentalPreference; rng?: () => number } = {}): Placement {
  const items: Quiz['items'] = [];
  const tiers: QuizLevel[] = [];
  for (const [i, t] of TIERS.entries()) {
    const q = generateQuiz({ topic: t.topic, count: t.count, level: t.tier, ...opts });
    for (const it of q.items) {
      items.push({ ...it, id: `p${i + 1}` });
      tiers.push(t.tier);
    }
  }
  return { quiz: { id: `placement-${Date.now().toString(36)}`, topic: 'mixed', level: 'medium', items }, tiers };
}

/**
 * The level from the two halves. Playing sets the floor of what the learner
 * can do; theory confirms it or holds it back by one level, since a player
 * who strums well but cannot yet name chord tones still has intermediate work
 * to do. Theory lifts only a beginner, by one level; above that the level is what they can play.
 */
export function placeLevel(playing: number, correct: Record<QuizLevel, number>, asked: Record<QuizLevel, number>): { level: Level; why: string } {
  const LEVELS: Level[] = ['beginner', 'intermediate', 'advanced', 'expert'];
  const rate = (t: QuizLevel) => (asked[t] ? correct[t] / asked[t] : 0);
  // Theory level: the highest tier answered mostly right, with the tiers below it also passed.
  let theory = 0;
  if (rate('easy') >= 2 / 3) theory = 1;
  if (theory === 1 && rate('medium') >= 2 / 3) theory = 2;
  if (theory === 2 && rate('hard') >= 2 / 3) theory = 3;
  const play = Math.max(0, Math.min(3, playing));
  let idx = play;
  let why = `you can ${play === 0 ? 'start from the first chords' : PLAYING_STEPS[play - 1].text.replace(/^I can /, '')}`;
  if (theory < play) {
    idx = Math.max(theory, play - 1);
    why += `, and the theory questions show some gaps to fill first`;
  } else if (theory > play) {
    // Knowing theory lets a beginner skip the very first steps; past that, the level is
    // what the hands can do, and strong theory only means the lessons will move fast.
    if (play === 0) {
      idx = 1;
      why += ', and you already know the basics of theory';
    } else why += ', and your theory is ahead of your playing, so these lessons will move quickly';
  } else why += ', and the theory questions confirm it';
  return { level: LEVELS[idx], why };
}

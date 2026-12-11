'use client';

import { useState } from 'react';
import type { QuizLevel } from '@/lib/quiz/generate';
import { PLAYING_STEPS, placeLevel, type Level, type Placement } from '@/lib/quiz/placement';
import { setLevel, useProgress } from '@/lib/progress/store';
import { recordAnswers } from '@/lib/progress/mastery';
import { QuizCard } from './QuizCard';

const LABEL: Record<Level, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', expert: 'Expert' };

/**
 * A placement check in the chat: what the learner can play (ticked by them),
 * then nine graded questions from easy to hard, then a level from the app.
 */
export function PlacementCard({ placement, onSend, interactive }: { placement: Placement; onSend: (t: string) => void; interactive: boolean }) {
  const progress = useProgress();
  const [ticked, setTicked] = useState<boolean[]>(PLAYING_STEPS.map(() => false));
  const [phase, setPhase] = useState<'playing' | 'quiz' | 'result'>('playing');
  const [result, setResult] = useState<{ level: Level; why: string; score: string } | null>(null);
  const [saved, setSaved] = useState(false);
  // Milestones build on each other: count the ticks from the first one up.
  const playing = ticked.findIndex((t) => !t) === -1 ? ticked.length : ticked.findIndex((t) => !t);

  const finish = (answers: Array<{ correct: boolean }>) => {
    recordAnswers(answers.map((a, i) => ({ skill: placement.quiz.items[i].skill, label: placement.quiz.items[i].skillLabel, correct: a.correct })));
    const correct: Record<QuizLevel, number> = { easy: 0, medium: 0, hard: 0 };
    const asked: Record<QuizLevel, number> = { easy: 0, medium: 0, hard: 0 };
    placement.tiers.forEach((t, i) => {
      asked[t]++;
      if (answers[i]?.correct) correct[t]++;
    });
    const r = placeLevel(playing, correct, asked);
    setResult({ ...r, score: `${correct.easy + correct.medium + correct.hard} of ${placement.tiers.length} (easy ${correct.easy}/${asked.easy}, medium ${correct.medium}/${asked.medium}, hard ${correct.hard}/${asked.hard})` });
    setPhase('result');
  };

  return (
    <section className="placement" aria-label="Placement check">
      <header>
        <p className="placement__kicker">Placement check · about 4 minutes</p>
        <h3 className="placement__title">Find your level</h3>
      </header>

      {phase === 'playing' && (
        <>
          <p className="placement__lead">First, what can you already play? Tick each one that is true for you.</p>
          <ul className="placement__steps">
            {PLAYING_STEPS.map((s, i) => (
              <li key={s.id}>
                <label className="placement__step">
                  <input type="checkbox" checked={ticked[i]} onChange={(e) => setTicked(ticked.map((x, j) => (j === i ? e.target.checked : x)))} />
                  <span>{s.text}</span>
                </label>
              </li>
            ))}
          </ul>
          <button className="btn btn--primary" onClick={() => setPhase('quiz')}>
            Next: nine quick questions
          </button>
        </>
      )}

      {phase === 'quiz' && (
        <>
          <p className="placement__lead">They start easy and get harder. Guessing is fine; a wrong answer just tells me where to start.</p>
          <QuizCard quiz={placement.quiz} onDone={() => {}} record={finish} interactive />
        </>
      )}

      {phase === 'result' && result && (
        <div className="placement__result" role="status">
          <p className="placement__level">
            Your level: <strong>{LABEL[result.level]}</strong>
          </p>
          <p>
            Because {result.why}. Questions right: {result.score}.
          </p>
          <div className="placement__actions">
            {!saved ? (
              <button
                className="btn btn--primary btn--sm"
                onClick={() => {
                  setLevel(result.level);
                  setSaved(true);
                  if (interactive) onSend(`My placement check put me at ${result.level} (${result.score}; playing: ${playing ? PLAYING_STEPS[playing - 1].text : 'just starting'}). Where should I start?`);
                }}
              >
                Set my level to {LABEL[result.level]} and start
              </button>
            ) : (
              <p className="placement__saved">Level set to {LABEL[result.level]}.</p>
            )}
            {!saved && progress.level && progress.level !== result.level && (
              <button className="btn btn--secondary btn--sm" onClick={() => setSaved(true)}>
                Keep {LABEL[progress.level]}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

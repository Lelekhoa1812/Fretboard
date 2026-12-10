'use client';

import { useRef, useState } from 'react';
import type { Quiz } from '@/lib/quiz/generate';

type Answer = { choice: string; correct: boolean };

/**
 * An engine-graded quiz inside the chat. The answer key is in the tool result,
 * so grading never touches the model. "Show me the answers" is always there.
 */
export function QuizCard({
  quiz,
  onDone,
  record,
  interactive,
}: {
  quiz: Quiz;
  onDone: (summary: string) => void;
  record: (a: Array<{ skill: string; label: string; correct: boolean }>) => void;
  interactive: boolean;
}) {
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [revealed, setRevealed] = useState(false);
  const recorded = useRef(false);
  const items = quiz.items;
  const current = items.findIndex((it) => !answers[it.id]);
  const finished = current === -1;
  const right = items.filter((it) => answers[it.id]?.correct).length;

  const choose = (id: string, choice: string, answer: string) => {
    if (answers[id] || revealed) return;
    const next = { ...answers, [id]: { choice, correct: choice === answer } };
    setAnswers(next);
    if (items.every((it) => next[it.id]) && !recorded.current) {
      recorded.current = true;
      record(items.map((it) => ({ skill: it.skill, label: it.skillLabel, correct: next[it.id].correct })));
    }
  };

  if (revealed) {
    return (
      <section className="quiz" aria-label="Quiz answers">
        <ol className="quiz__review">
          {items.map((it) => (
            <li key={it.id}>
              <p className="quiz__q">{it.prompt}</p>
              <p className="quiz__a">
                <strong>{it.answer}</strong> · {it.explain}
              </p>
            </li>
          ))}
        </ol>
      </section>
    );
  }

  if (finished) {
    const misses = items.filter((it) => !answers[it.id].correct);
    return (
      <section className="quiz" aria-label="Quiz results">
        <p className="quiz__score">
          {right} of {items.length} right
        </p>
        <ol className="quiz__review">
          {items.map((it) => (
            <li key={it.id} className={answers[it.id].correct ? 'quiz__ok' : 'quiz__miss'}>
              <p className="quiz__q">{it.prompt}</p>
              <p className="quiz__a">
                {answers[it.id].correct ? '✓ ' : `✗ You chose ${answers[it.id].choice}. `}
                <strong>{it.answer}</strong> · {it.explain}
              </p>
            </li>
          ))}
        </ol>
        {misses.length > 0 && interactive && (
          <button
            className="btn btn--secondary btn--sm"
            onClick={() =>
              onDone(
                `I finished the quiz: ${right} of ${items.length}. I missed: ${misses
                  .map((m) => `"${m.prompt}" (I chose ${answers[m.id].choice}, the answer is ${m.answer})`)
                  .join('; ')}. Help me understand why, and give me a quick way to remember it.`,
              )
            }
          >
            Explain my misses
          </button>
        )}
      </section>
    );
  }

  const it = items[current];
  return (
    <section className="quiz" aria-label={`Quiz, question ${current + 1} of ${items.length}`}>
      <p className="quiz__count">
        Question {current + 1} of {items.length}
      </p>
      <p className="quiz__q" id={`${quiz.id}-${it.id}`}>
        {it.prompt}
      </p>
      <div className="quiz__options" role="group" aria-labelledby={`${quiz.id}-${it.id}`}>
        {it.options.map((o) => (
          <button key={o} className="option quiz__option" onClick={() => choose(it.id, o, it.answer)}>
            {o}
          </button>
        ))}
      </div>
      <button className="link" onClick={() => setRevealed(true)}>
        Just show me the answers
      </button>
    </section>
  );
}

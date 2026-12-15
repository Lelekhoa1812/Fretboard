'use client';

import { ago } from '@/lib/coach/learner';
import { forgetLearner, rememberLearner, useLearner } from '@/lib/progress/learner-store';

/**
 * Shown above the starters when the coach already knows something about this learner: the task it set
 * last time (one tap says how it went), and a plain list of what it remembers with a way to clear it.
 */
export function LearnerCard({ onSend }: { onSend: (text: string) => void }) {
  const l = useLearner();
  const open = l.assignment && !l.assignment.outcome ? l.assignment : null;
  const known = [l.goal && `Goal: ${l.goal}`, l.minutesPerDay && `Time: ${l.minutesPerDay} minutes a day`, l.background && `Background: ${l.background}`, ...l.struggles.map((s) => `Working on: ${s}`), ...l.preferences.map((p) => `Prefers: ${p}`)].filter(Boolean) as string[];
  if (!open && !known.length) return null;

  const report = (outcome: 'done' | 'partial' | 'skipped', words: string) => {
    rememberLearner({ assignmentOutcome: outcome });
    onSend(`About the practice you set me (${open!.task}): ${words}`);
  };

  return (
    <section className="learner" aria-label="Where you left off">
      {open && (
        <div className="learner__task">
          <p className="learner__title">Where you left off</p>
          <p className="learner__text">
            {open.task}
            {open.criterion ? ` (good looks like: ${open.criterion})` : ''}. Set {ago(open.setOn)}. How did it go?
          </p>
          <div className="learner__actions">
            <button className="starter" onClick={() => report('done', 'I did it and it went well.')}>I did it</button>
            <button className="starter" onClick={() => report('partial', 'I did part of it and got stuck.')}>Part of it</button>
            <button className="starter" onClick={() => report('skipped', 'I did not get to it. Can we make it easier or shorter?')}>Didn’t get to it</button>
          </div>
        </div>
      )}
      {known.length > 0 && (
        <details className="learner__known">
          <summary>What the coach remembers about you</summary>
          <ul>
            {known.map((k) => <li key={k}>{k}</li>)}
          </ul>
          <p className="learner__note">Kept on this device only, and only what you told the coach.</p>
          <button className="learner__forget" onClick={forgetLearner}>Forget all of this</button>
        </details>
      )}
    </section>
  );
}

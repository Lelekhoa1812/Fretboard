'use client';

import { useShell } from '../shell';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { parseChordSymbol } from '@/lib/theory/chords';
import { parseNote, pc } from '@/lib/theory/notes';
import { SCALE_BY_ID } from '@/lib/theory/scales';
import {
  activeDays,
  clearPlan,
  dayKey,
  milestones,
  minutesInLastDays,
  resetProgress,
  setLevel,
  streak,
  togglePlanItem,
  useProgress,
  type PlanItem,
  type ProgressData,
} from '@/lib/progress/store';
import { accuracy, isDue, placesKnown, resetMastery, reviewOrder, useMastery } from '@/lib/progress/mastery';
import { dueReviews, forgetLearned, markLearned, reviewLearned, useLearned, type LearnedItem } from '@/lib/progress/learned';
import { IconCheck } from '../icons';
import { unitsFor } from '@/lib/lessons/curriculum';
import { readOpenLesson, type OpenLesson } from '@/lib/lessons/current';
import { planHandout, printHandout } from '@/lib/lessons/handout';
import type { Level } from '@/lib/theory/rhythm';
import { useWorkbench } from '../state';
import { Backup } from './Backup';
import { RhythmTap } from './RhythmTap';
import { ReadingDrill } from './ReadingDrill';
import { INSTRUMENT_BY_ID } from '@/lib/theory/instruments';
import { LEVELS } from '../coach/LevelPicker';


export function PracticePanel({ onAskCoach, onAsk, onOpenLesson }: { onAskCoach: () => void; onAsk?: (text: string) => void; onOpenLesson?: () => void }) {
  const p = useProgress();
  const days = useMemo(() => activeDays(p), [p]);
  const s = streak(p);
  const week = minutesInLastDays(p, 7);
  const today = p.minutes[dayKey()] ?? 0;
  const { state } = useWorkbench();
  const ms = useMemo(() => milestones(p, state.instrument), [p, state.instrument]);

  return (
    <section className="practice" aria-label="Practice">
      <div className="panel-head">
        <h2 className="panel-title">Practice</h2>
      </div>

      <section className="level" aria-labelledby="level-h">
        <h3 id="level-h" className="section-h">Your level</h3>
        <p className="practice__note">The coach pitches its answers to this.</p>
        <div className="seg" role="radiogroup" aria-label="Your level">
          {LEVELS.map((l) => (
            <button key={l.id} role="radio" aria-checked={p.level === l.id} className="seg__item" onClick={() => setLevel(p.level === l.id ? null : l.id)}>
              {l.label}
            </button>
          ))}
        </div>
      </section>

      <LearningPath p={p} onAsk={onAsk} onOpenLesson={onOpenLesson} />

      <dl className="stats">
        <div className="stat">
          <dt>Today</dt>
          <dd>
            {Math.round(today)}
            <span className="stat__unit">min</span>
          </dd>
        </div>
        <div className="stat">
          <dt>Last 7 days</dt>
          <dd>
            {week}
            <span className="stat__unit">min</span>
          </dd>
        </div>
        <div className="stat">
          <dt>Streak</dt>
          <dd>
            {s}
            <span className="stat__unit">{s === 1 ? 'day' : 'days'}</span>
          </dd>
        </div>
      </dl>
      <WeekRow days={days} minutes={p.minutes} />
      <p className="practice__note">Minutes count while you are actively exploring, listening or working through a plan. Everything is stored on this device only.</p>

      <Plan p={p} onAskCoach={onAskCoach} />
      <FindNotes />
      <RhythmTap />
      <ReadingDrill />
      <LearnedReviews />
      <Skills />

      <section className="milestones" aria-labelledby="ms-h">
        <h3 id="ms-h" className="section-h">Milestones</h3>
        <ul>
          {ms.map((m) => (
            <li key={m.id} className={m.achieved ? 'ms ms--done' : 'ms'}>
              <span className="ms__mark" aria-hidden>{m.achieved ? <IconCheck width={14} height={14} /> : null}</span>
              <span className="ms__text">
                <span className="ms__title">{m.title}</span>
                <span className="ms__detail">{m.detail}</span>
              </span>
              {m.progress && (
                <span className="ms__count" aria-label={`${m.progress[0]} of ${m.progress[1]}`}>
                  {m.progress[0]}/{m.progress[1]}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      <Backup />
      <ResetProgress />
    </section>
  );
}

/** The units for the learner's level, with the ones finished in a lesson ticked. */
function LearningPath({ p, onAsk, onOpenLesson }: { p: ProgressData; onAsk?: (text: string) => void; onOpenLesson?: () => void }) {
  const { state } = useWorkbench();
  // A lesson left part-way is picked up where it was, not asked for again from step 1.
  const [under, setUnder] = useState<OpenLesson | null>(null);
  useEffect(() => setUnder(readOpenLesson()), [p]);
  const level = (p.level ?? 'beginner') as Level;
  const units = unitsFor(level, state.instrument);
  const done = new Set(
    p.events.flatMap((e) => (e.type === 'lesson' ? [e.unit ?? '', ...units.filter((u) => e.title.toLowerCase().includes(u.title.toLowerCase())).map((u) => u.id)] : [])),
  );
  const next = units.find((u) => !done.has(u.id));
  const learned = useLearned();
  return (
    <section className="path" aria-labelledby="path-h">
      <h3 id="path-h" className="section-h">
        Learning path · {level[0].toUpperCase() + level.slice(1)}
      </h3>
      {!p.level && <p className="practice__note">The beginner path, until you pick a level.</p>}
      <ol className="path__units">
        {units.map((u) => (
          <li key={u.id} className={`path__unit ${done.has(u.id) ? 'path__unit--done' : ''} ${u === next ? 'path__unit--next' : ''}`}>
            <span className="path__mark" aria-hidden>{done.has(u.id) ? <IconCheck width={14} height={14} /> : null}</span>
            <span className="path__text">
              <span className="path__title">
                {u.title}
                {done.has(u.id) && <span className="sr-only"> (finished)</span>}
              </span>
              {/* Only the next lesson says what it covers: the rest are a list to come back to. */}
              {u === next && <span className="path__goals">{u.goals.join(' · ')}</span>}
            </span>
            <span className="path__acts">
            {learned.items[u.id] ? (
              <span className="path__learned">Learned · {reviewWhen(learned.items[u.id])}</span>
            ) : (
              <button className="btn btn--ghost btn--sm" aria-label={`Mark learned: ${u.title}`} onClick={() => markLearned(u.id, u.title)}>
                Mark learned
              </button>
            )}
            {under && onOpenLesson && (under.unit === u.id || under.title.toLowerCase().includes(u.title.toLowerCase())) ? (
              <button className="btn btn--primary btn--sm" aria-label={`Carry on: ${u.title}, step ${under.step + 1} of ${under.steps}`} onClick={onOpenLesson}>
                Carry on
              </button>
            ) : (
              onAsk && (
                <button className="btn btn--secondary btn--sm" aria-label={`${done.has(u.id) ? 'Again' : 'Teach me'}: ${u.title}`} onClick={() => onAsk(`Teach me the lesson "${u.title}" (unit ${u.id}).`)}>
                  {done.has(u.id) ? 'Again' : 'Teach me'}
                </button>
              )
            )}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** "1 minute", "12 minutes": a day that counts as practised shows at least a minute. */
export function minutesLabel(min: number): string {
  const m = Math.max(1, Math.round(min));
  return `${m} minute${m === 1 ? '' : 's'}`;
}

const noSubscribe = () => () => {};
/** False in the page the server built, true once running here. */
const useHere = () => useSyncExternalStore(noSubscribe, () => true, () => false);

function WeekRow({ days, minutes }: { days: Set<string>; minutes: Record<string, number> }) {
  // The page is built once and read for days: its dates would be the build's, not the reader's.
  if (!useHere()) return <ol className="days" aria-hidden>{Array.from({ length: 14 }, (_, i) => <li key={i} className="day"><span className="day__dow">&nbsp;</span></li>)}</ol>;
  const cells = Array.from({ length: 14 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (13 - i));
    const k = dayKey(d);
    return { k, d, active: days.has(k), min: minutes[k] ?? 0 };
  });
  return (
    <ol className="days" aria-label="Practice over the last two weeks">
      {cells.map((c) => (
        <li
          key={c.k}
          className={`day ${c.active ? 'day--on' : ''} ${c.k === dayKey() ? 'day--today' : ''}`}
          title={`${c.d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}: ${Math.round(c.min)} min`}
        >
          <span className="sr-only">
            {c.d.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })}: {c.active ? minutesLabel(c.min) : 'no practice'}
          </span>
          <span aria-hidden className="day__dow">{c.d.toLocaleDateString('en-AU', { weekday: 'narrow' })}</span>
        </li>
      ))}
    </ol>
  );
}

/** An example plan request that suits the instrument. */
export function planExample(instrument: string): string {
  const family = INSTRUMENT_BY_ID.get(instrument as never)?.family;
  if (family === 'keyboard') return 'a week of 20-minute sessions on scales hands together';
  if (family === 'bowed') return 'a week of 20-minute sessions on bowing and the D major scale';
  if (instrument.startsWith('bass')) return 'a week of 20-minute sessions on root and fifth bass lines';
  return 'a week of 20-minute sessions on my first open chords';
}

function Plan({ p, onAskCoach }: { p: ProgressData; onAskCoach: () => void }) {
  const { revealNeck } = useShell();
  const { state, dispatch } = useWorkbench();
  const plan = p.plan;
  if (!plan) {
    return (
      <section className="plan plan--empty" aria-labelledby="plan-h">
        <h3 id="plan-h" className="section-h">Plan</h3>
        <p className="practice__note">No plan yet. Ask the coach for one, for example “{planExample(state.instrument)}”, and it will appear here as a checklist.</p>
        <button className="btn btn--secondary btn--sm" onClick={onAskCoach}>
          Ask the coach for a plan
        </button>
      </section>
    );
  }
  const total = plan.days.reduce((a, d) => a + d.items.length, 0);
  const done = Object.keys(plan.done).length;

  const show = (it: PlanItem) => {
    if (!it.show) return;
    revealNeck();
    if (it.show.chord) {
      const c = parseChordSymbol(it.show.chord);
      if (c) dispatch({ type: 'set', patch: { view: 'chords', rootPc: pc(c.root), chordQuality: c.quality.id, voicingId: null, range: null, caption: it.title, coachNotes: null } });
    } else if (it.show.root && it.show.scale && SCALE_BY_ID.has(it.show.scale)) {
      const r = parseNote(it.show.root);
      if (r) dispatch({ type: 'set', patch: { view: 'scales', rootPc: pc(r), scaleType: it.show.scale, voicingId: null, range: null, caption: it.title, coachNotes: null } });
    }
  };

  return (
    <section className="plan" aria-labelledby="plan-h">
      <div className="plan__head">
        <h3 id="plan-h" className="section-h">{plan.title}</h3>
        <span className="plan__count">
          {done}/{total} done
        </span>
      </div>
      <p className="practice__note">{plan.goal} · about {plan.minutesPerDay} min a day</p>
      <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label="Plan progress">
        <span style={{ transform: `scaleX(${total ? done / total : 0})` }} />
      </div>
      <ol className="plan__days">
        {plan.days.map((d, di) => (
          <li key={di} className="plan__day">
            <p className="plan__dayname">
              {d.label} <span>{d.focus}</span>
            </p>
            <ul>
              {d.items.map((it, ii) => {
                const isDone = !!plan.done[`${di}:${ii}`];
                return (
                  <li key={ii} className={isDone ? 'pitem pitem--done' : 'pitem'}>
                    <label className="pitem__check">
                      <input type="checkbox" checked={isDone} onChange={() => togglePlanItem(di, ii)} />
                      <span className="pitem__title">{it.title}</span>
                      <span className="pitem__min">{it.minutes} min</span>
                    </label>
                    <p className="pitem__detail">{it.detail}</p>
                    {it.show && (
                      <button className="link" onClick={() => show(it)}>
                        Show on fretboard
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>
      <span className="plancard__actions">
        <button className="btn btn--secondary btn--sm" onClick={() => printHandout(planHandout(plan, state.instrument, state.tuning))}>
          Print plan
        </button>
        <button
          className="btn btn--ghost btn--sm"
          onClick={() => {
            if (confirm(`Remove “${plan.title}”? Ticked items are cleared too.`)) clearPlan();
          }}
        >
          Remove plan
        </button>
      </span>
    </section>
  );
}

/** The way into the find-the-note game, which is played on the neck or keys themselves. */
function FindNotes() {
  const { revealNeck } = useShell();
  const { state, dispatch } = useWorkbench();
  const keys = INSTRUMENT_BY_ID.get(state.instrument)?.family === 'keyboard';
  const known = placesKnown(useMastery(), state.instrument);
  return (
    <section className="plan" aria-labelledby="find-h">
      <h3 id="find-h" className="section-h">Find the note</h3>
      <p className="practice__note">A one-minute game on the {keys ? 'keys' : 'neck'}. Notes you miss come back more often until you know them.
        {known.seen > 0 && ` So far ${Math.round((known.right / known.seen) * 100)}% right${known.due ? `, with ${known.due} due again` : ''}.`}
      </p>
      <button
        className="btn btn--secondary btn--sm"
        onClick={() => {
          dispatch({ type: 'set', patch: { training: true } });
          revealNeck();
        }}
      >
        Play a round
      </button>
    </section>
  );
}

function ResetProgress() {
  const [armed, setArmed] = useState(false);
  return (
    <div className="danger">
      {armed ? (
        <>
          <p className="practice__note">This clears minutes, streak, milestones and your plan on this device. It cannot be undone.</p>
          <div className="danger__row">
            <button
              className="btn btn--danger btn--sm"
              onClick={() => {
                resetProgress();
                setArmed(false);
              }}
            >
              Clear all practice history
            </button>
            <button className="btn btn--ghost btn--sm" onClick={() => setArmed(false)}>
              Keep it
            </button>
          </div>
        </>
      ) : (
        <button className="link link--quiet" onClick={() => setArmed(true)}>
          Clear practice history…
        </button>
      )}
    </div>
  );
}

/** "review due now", or the date of the next review. */
function reviewWhen(item: LearnedItem): string {
  if (item.dueAt <= Date.now()) return 'review due now';
  return `next review ${new Date(item.dueAt).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}`;
}

/** Lessons the learner marked learned, and the ones due for a spaced review. The learner says how each review went. */
function LearnedReviews() {
  const data = useLearned();
  const items = Object.values(data.items).sort((a, b) => a.title.localeCompare(b.title));
  if (items.length === 0) return null;
  const due = dueReviews(data);
  return (
    <section className="plan" aria-labelledby="review-h">
      <div className="plan__head">
        <h3 id="review-h" className="section-h">Review</h3>
      </div>
      <p className="practice__note">You marked these learned, so the app cannot check them. Say how each one went when it comes back.</p>
      {due.length > 0 && (
        <ul className="skills" aria-label="Due for review">
          {due.map((item) => (
            <li key={item.id} className="skills__row">
              <span>{item.title}</span>
              <span className="skills__meta">
                <button className="btn btn--secondary btn--sm" aria-label={`Still got it: ${item.title}`} onClick={() => reviewLearned(item.id, true)}>
                  Still got it
                </button>{' '}
                <button className="btn btn--ghost btn--sm" aria-label={`Need it again: ${item.title}`} onClick={() => reviewLearned(item.id, false)}>
                  Need it again
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <ul className="skills" aria-label="Learned">
        {items.map((item) => (
          <li key={item.id} className="skills__row">
            <span>{item.title}</span>
            <span className="skills__meta">
              {reviewWhen(item)}{' '}
              <button className="link link--quiet" aria-label={`Forget: ${item.title}`} onClick={() => forgetLearned(item.id)}>
                Forget
              </button>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What quizzes have shown, in plain numbers the learner can inspect and clear. */
function Skills() {
  const m = useMastery();
  const rows = reviewOrder(m);
  if (rows.length === 0) return null;
  return (
    <section className="plan" aria-labelledby="skills-h">
      <div className="plan__head">
        <h3 id="skills-h" className="section-h">Skills from quizzes</h3>
        <button className="link" onClick={() => confirm('Clear everything the quizzes have recorded on this device?') && resetMastery()}>
          Clear
        </button>
      </div>
      <p className="practice__note">Graded by the app, stored only on this device. The coach uses it to choose what to quiz you on.</p>
      <ul className="skills">
        {rows.slice(0, 8).map(([k, s]) => (
          <li key={k} className="skills__row">
            <span>{s.label}</span>
            <span className="skills__meta">
              {Math.round(accuracy(s) * 100)}% of {s.seen}
              {isDue(s) ? ' · due' : ''}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

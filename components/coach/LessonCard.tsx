'use client';

import { useEffect, useMemo, useState } from 'react';
import { parseChordSymbol } from '@/lib/theory/chords';
import { parseNote, pc } from '@/lib/theory/notes';
import { GROOVE_BY_ID } from '@/lib/theory/rhythm';
import { generateQuiz, type QuizTopic } from '@/lib/quiz/generate';
import { quizLevelFor } from '@/lib/lessons/curriculum';
import { keepOpenLesson, lessonFinished, readOpenLesson, setCurrentLesson } from '@/lib/lessons/current';
import { logEvent } from '@/lib/progress/store';
import { recordAnswers } from '@/lib/progress/mastery';
import { typeset } from '../Typeset';
import { useShell } from '../shell';
import { useWorkbench } from '../state';
import { QuizCard } from './QuizCard';
import { ChordCheck } from './ChordCheck';
import { ChangesCard } from './ChangesCard';
import { RhythmPlayer, voiceChords } from './RhythmPlayer';
import { getTuning } from '@/lib/theory/instruments';
import { commonVoicing } from '@/lib/theory/voicings';
import { strum } from '@/lib/audio/synth';
import type { Level } from '@/lib/theory/rhythm';
import { lessonHandout, printHandout } from '@/lib/lessons/handout';

interface Step {
  title: string;
  text: string;
  show?: { chord?: string; root?: string; scale?: string; notes?: string[] };
  groove?: string;
  chords?: string[];
  bpm?: number;
  check?: QuizTopic;
  /** The part of the neck a neck check asks about: string numbers (1 = highest) and the highest fret. */
  check_scope?: { strings?: number[]; up_to_fret?: number };
}

export interface Lesson {
  title: string;
  level: Level;
  objective: string;
  minutes: number;
  unit?: string;
  steps: Step[];
}

const LEVEL_LABEL: Record<Level, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', expert: 'Expert' };

/**
 * A lesson the user steps through: one idea per step, with the fretboard,
 * a groove to play and an app-graded check. Nothing happens to the
 * fretboard until the user presses a step's button.
 */
export function LessonCard({ lesson, onSend, interactive }: { lesson: Lesson; onSend: (t: string) => void; interactive: boolean }) {
  const { state, dispatch } = useWorkbench();
  const { revealNeck } = useShell();
  // A lesson left part-way reopens at the step the learner reached (only the latest, live card).
  const [i, setI] = useState(() => {
    const n = lesson.steps?.length ?? 0;
    // A finished lesson reopens on its last step, where What's next? is.
    if (interactive && n && lessonFinished(lesson.title)) return n - 1;
    const kept = interactive ? readOpenLesson() : null;
    return kept && kept.title === lesson.title && kept.steps === n ? kept.step : 0;
  });
  const [checking, setChecking] = useState(false);
  const [drilling, setDrilling] = useState(false);
  const [finished, setFinished] = useState(() => interactive && lessonFinished(lesson.title));
  const steps = lesson.steps ?? [];
  const step = steps[i];
  // The live card records that this lesson is under way, so the Fretboard and Practice can offer Carry on.
  useEffect(() => {
    if (!interactive || !steps.length || finished) return;
    keepOpenLesson({ title: lesson.title, unit: lesson.unit, step: i, steps: steps.length });
    setCurrentLesson(`"${lesson.title}" (${level}), step ${i + 1} of ${steps.length}: ${steps[i]?.title ?? ''}`);
    // Only when the card first goes live; later steps are recorded by go().
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interactive]);
  const level = (LEVEL_LABEL[lesson.level] ? lesson.level : 'beginner') as Level;

  const go = (n: number) => {
    setI(n);
    setChecking(false);
    setDrilling(false);
    setCurrentLesson(`"${lesson.title}" (${level}), step ${n + 1} of ${steps.length}: ${steps[n]?.title ?? ''}`);
    keepOpenLesson({ title: lesson.title, unit: lesson.unit, step: n, steps: steps.length });
  };

  const quiz = useMemo(
    () =>
      step?.check
        ? generateQuiz({
            topic: step.check,
            count: 4,
            level: quizLevelFor(level),
            instrument: state.instrument,
            tuning: state.tuning,
            accidentals: state.accidentals,
            strings: step.check_scope?.strings,
            maxFret: step.check_scope?.up_to_fret,
          })
        : null,
    // A new quiz per step; changing instrument mid-step should not reshuffle answers.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [i, step?.check],
  );

  if (!step) return null;

  const show = () => {
    const s = step.show;
    if (!s) return;
    if (s.chord) {
      const c = parseChordSymbol(s.chord);
      if (!c) return;
      const v = voiceChords([c], getTuning(state.instrument, state.tuning), state.frets)[0];
      dispatch({ type: 'set', patch: { view: 'chords', rootPc: pc(c.root), chordQuality: c.quality.id, voicingId: v?.id ?? null, range: null, caption: `${lesson.title}: ${step.title}`, coachNotes: null } });
      if (v) strum(v.notes.map((n) => n.midi));
    } else if (s.scale && s.root) {
      const r = parseNote(s.root);
      if (!r) return;
      dispatch({ type: 'set', patch: { view: 'scales', rootPc: pc(r), scaleType: s.scale, voicingId: null, range: null, caption: `${lesson.title}: ${step.title}`, coachNotes: null } });
    } else if (s.notes?.length) {
      const pcs = s.notes.map((n) => parseNote(n)).filter(Boolean).map((n) => pc(n!));
      dispatch({ type: 'set', patch: { coachNotes: pcs, range: null, caption: `${lesson.title}: ${step.title}` } });
    }
    revealNeck();
  };

  const loadChords = () => {
    if (!step.chords?.length) return;
    const chords = step.chords.map((c) => parseChordSymbol(c)?.symbol).filter((c): c is string => !!c);
    dispatch({ type: 'set', patch: { progression: { title: lesson.title, bpm: step.bpm ?? 80, beatsPerChord: 4, chords }, progressionIndex: 0 } });
    revealNeck();
  };

  const groove = step.groove ? GROOVE_BY_ID.get(step.groove) : undefined;
  // The engine's shape and fingering for each chord in the step, so the card is right whatever the text says.
  const fingerName = ['open', 'index', 'middle', 'ring', 'little'];
  const shapeLines = state.instrument.startsWith('bass')
    ? []
    : [...new Set([step.show?.chord, ...(step.chords ?? [])].filter((x): x is string => !!x))].slice(0, 6).flatMap((sym) => {
        const c = parseChordSymbol(sym);
        const v = c && commonVoicing(c, getTuning(state.instrument, state.tuning));
        if (!v) return [];
        const n = v.frets.length;
        const parts = v.frets
          .map((f, i) => (f && v.fingers[i] ? `${fingerName[v.fingers[i]!]} on string ${n - i} fret ${f}` : null))
          .filter(Boolean);
        return [`${c!.label}: ${v.frets.map((f) => (f === null ? 'x' : f)).join(' ')}${parts.length ? ` · ${parts.join(', ')}` : ''}`];
      });
  // Chords the learner can play for the listener to check (not on bass, where the listener can't name chords).
  const toCheck = state.instrument.startsWith('bass')
    ? []
    : (step.show?.chord ? [step.show.chord] : (step.chords ?? [])).filter((c) => parseChordSymbol(c)).slice(0, 6);
  const showLabel = step.show?.chord
    ? `Show ${parseChordSymbol(step.show.chord)?.label ?? step.show.chord}`
    : step.show?.scale && step.show.root
      ? `Show the scale`
      : step.show?.notes?.length
        ? 'Show the notes'
        : null;

  const finish = () => {
    setFinished(true);
    setCurrentLesson(undefined);
    keepOpenLesson({ title: lesson.title, unit: lesson.unit, step: i, steps: steps.length }, true);
    logEvent({ type: 'lesson', title: lesson.title, level, unit: lesson.unit });
  };

  return (
    <section className="lesson" aria-label={`Lesson: ${lesson.title}`}>
      <header className="lesson__head">
        <span className="lesson__badge">{LEVEL_LABEL[level]} · {lesson.minutes} min</span>
        <h4 className="lesson__title">{lesson.title}</h4>
        <p className="lesson__goal">{lesson.objective}</p>
      </header>

      <ol className="lesson__dots" aria-label="Steps">
        {steps.map((s, n) => (
          <li key={n}>
            <button
              className="lesson__dot"
              aria-current={n === i ? 'step' : undefined}
              aria-label={`Step ${n + 1}: ${s.title}`}
              onClick={() => go(n)}
            />
          </li>
        ))}
      </ol>

      <div className="lesson__step">
        <p className="lesson__count">Step {i + 1} of {steps.length}</p>
        <h5 className="lesson__steptitle">{step.title}</h5>
        <p className="lesson__text">{typeset(step.text)}</p>
        {shapeLines.length > 0 && (
          <ul className="lesson__shapes" aria-label="Shapes">
            {shapeLines.map((l) => (
              <li key={l}>{typeset(l)}</li>
            ))}
          </ul>
        )}
        {(
          <div className="lesson__actions">
            {showLabel && <button className="btn btn--secondary btn--sm" onClick={show}>{typeset(showLabel)}</button>}
            {step.chords?.length && !groove ? (
              <button className="btn btn--secondary btn--sm" onClick={loadChords}>
                Load {step.chords.length} chord{step.chords.length > 1 ? 's' : ''} into the player
              </button>
            ) : null}
            {step.check && !checking && <button className="btn btn--secondary btn--sm" onClick={() => setChecking(true)}>Check yourself</button>}
            <button className="link" onClick={() => onSend(`I'm stuck on step ${i + 1} of the lesson "${lesson.title}" (${step.title}). Can you explain it another way, more simply?`)}>
              Stuck? Ask the coach
            </button>
          </div>
        )}
        {groove && (
          <RhythmPlayer
            compact
            rhythm={{ id: groove.id, name: groove.name, meter: groove.meter, perBeat: groove.perBeat, pattern: groove.pattern, swing: groove.swing, bpm: step.bpm ?? Math.round((groove.bpm[0] + groove.bpm[1]) / 2), chords: step.chords }}
          />
        )}
        {toCheck.length === 2 && interactive && !drilling && (
          <button className="link" onClick={() => setDrilling(true)}>
            Time your changes (one minute)
          </button>
        )}
        {drilling && toCheck.length === 2 && <ChangesCard key={`d${i}`} chords={[toCheck[0], toCheck[1]]} onAsk={onSend} />}
        {toCheck.length > 0 && interactive && <ChordCheck key={`${i}:${toCheck.join(',')}`} chords={toCheck} onAsk={onSend} />}
        {checking && quiz && <QuizCard key={`${i}`} quiz={quiz} onDone={() => undefined} record={recordAnswers} interactive />}
      </div>

      <div className="lesson__nav">
        <span className="lesson__navleft">
          <button className="btn btn--ghost btn--sm" disabled={i === 0} onClick={() => go(i - 1)}>Back</button>
          <button className="link" onClick={() => printHandout(lessonHandout({ ...lesson, level }, state.instrument, state.tuning))}>Print handout</button>
        </span>
        {i < steps.length - 1 ? (
          <button className="btn btn--primary btn--sm" onClick={() => go(i + 1)}>Next step</button>
        ) : finished ? (
          interactive ? (
            <button className="btn btn--primary btn--sm" onClick={() => onSend(`I finished the lesson "${lesson.title}". What should I work on next?`)}>What's next?</button>
          ) : (
            <span className="lesson__done">Lesson finished ✓</span>
          )
        ) : (
          <button className="btn btn--primary btn--sm" onClick={finish}>Finish lesson</button>
        )}
      </div>
    </section>
  );
}

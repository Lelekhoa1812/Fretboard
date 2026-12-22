'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Display, Mark } from '@/lib/display';
import { answerFret, nextQuestion, noteQuestions, reachOf, rightNote, type NoteQuestion } from '@/lib/quiz/findnote';
import { getMastery, recordAnswers } from '@/lib/progress/mastery';
import { INSTRUMENT_BY_ID, getTuning, hasStrings, placeName, stepWord } from '@/lib/theory/instruments';
import { mod12, noteFromPc, noteLabel } from '@/lib/theory/notes';
import { strum } from '@/lib/audio/synth';
import { Fretboard } from '../Fretboard';
import { Keyboard } from '../Keyboard';
import { typeset } from '../Typeset';
import { useWorkbench } from '../state';

const ROUND_SECONDS = 60;
const MISS_MS = 1400;
const KEY = 'fretboard.notetrainer.v1';

interface Kept {
  naturals: boolean;
  best: Record<string, number>;
}
function readKept(): Kept {
  try {
    const k = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return { naturals: k?.naturals !== false, best: k?.best && typeof k.best === 'object' ? k.best : {} };
  } catch {
    return { naturals: true, best: {} };
  }
}
function keep(k: Kept) {
  try {
    localStorage.setItem(KEY, JSON.stringify(k));
  } catch {
    /* this visit only */
  }
}

/** A minute of finding notes on the player's own instrument. A miss shows the right place, then moves on. */
export function NoteTrainer({ orientation, wrap: Wrap }: { orientation: 'horizontal' | 'vertical'; wrap: (p: { orientation: 'horizontal' | 'vertical'; children: React.ReactNode }) => React.ReactNode }) {
  const { state, dispatch } = useWorkbench();
  const [kept, setKept] = useState<Kept>({ naturals: true, best: {} });
  useEffect(() => setKept(readKept()), []);
  const [phase, setPhase] = useState<'ready' | 'on' | 'over'>('ready');
  const [q, setQ] = useState<NoteQuestion | null>(null);
  const [left, setLeft] = useState(ROUND_SECONDS);
  const [score, setScore] = useState({ right: 0, wrong: 0 });
  const [missed, setMissed] = useState<Array<{ label: string }>>([]);
  /** The answer on show after a try, with whether it was right. */
  const [shown, setShown] = useState<{ ok: boolean; string: number | null; fret: number | null; said: string } | null>(null);
  const [newBest, setNewBest] = useState(false);
  const endsAt = useRef(0);
  const pause = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const go = useRef<HTMLButtonElement>(null);

  const inst = INSTRUMENT_BY_ID.get(state.instrument)!;
  const strings = getTuning(state.instrument, state.tuning).strings;
  const strung = hasStrings(state.instrument);
  const opts = useMemo(
    () => ({ instrument: state.instrument, tuning: state.tuning, frets: Math.min(state.frets, inst.maxFrets), accidentals: state.accidentals, naturals: kept.naturals }),
    [state.instrument, state.tuning, state.frets, state.accidentals, inst.maxFrets, kept.naturals],
  );
  const all = useMemo(() => noteQuestions(opts), [opts]);
  const name = useCallback((pc: number) => noteLabel(noteFromPc(mod12(pc), state.accidentals)), [state.accidentals]);

  // Another instrument or tuning is another game.
  useEffect(() => {
    clearTimeout(pause.current);
    setPhase('ready');
    setShown(null);
  }, [state.instrument, state.tuning]);
  useEffect(() => () => clearTimeout(pause.current), []);
  useEffect(() => go.current?.focus(), [phase]);

  const start = () => {
    setScore({ right: 0, wrong: 0 });
    setMissed([]);
    setShown(null);
    setNewBest(false);
    setLeft(ROUND_SECONDS);
    endsAt.current = Date.now() + ROUND_SECONDS * 1000;
    setQ(nextQuestion(all, getMastery(), null));
    setPhase('on');
  };

  useEffect(() => {
    if (phase !== 'on') return;
    const id = setInterval(() => {
      const s = Math.ceil((endsAt.current - Date.now()) / 1000);
      setLeft(Math.max(0, s));
      if (s <= 0) {
        clearTimeout(pause.current);
        setShown(null);
        setPhase('over');
      }
    }, 200);
    return () => clearInterval(id);
  }, [phase]);

  // The round's best is settled once, when it ends.
  useEffect(() => {
    if (phase !== 'over') return;
    setKept((k) => {
      if (score.right <= (k.best[state.instrument] ?? 0)) return k;
      const next = { ...k, best: { ...k.best, [state.instrument]: score.right } };
      keep(next);
      setNewBest(true);
      return next;
    });
  }, [phase]);

  const answer = (midi: number, string: number | null, fret: number | null) => {
    if (phase !== 'on' || !q || shown) return;
    if (strung) strum([midi], { gapMs: 0 });
    const ok = rightNote(q, midi, string);
    recordAnswers([{ skill: q.skill, label: q.label, correct: ok }]);
    setScore((s) => (ok ? { ...s, right: s.right + 1 } : { ...s, wrong: s.wrong + 1 }));
    if (!ok) setMissed((m) => (m.some((x) => x.label === q.label) ? m : [...m, { label: q.label }]));
    setShown({
      ok,
      string: ok ? string : q.string,
      fret: ok ? fret : answerFret(q, opts),
      said: ok ? 'Right.' : string !== null && string !== q.string ? `That was string ${strings.length - string}. Look at string ${strings.length - q.string!}.` : `That was ${name(midi)}. ${name(q.pc)} is ${strung ? placeWord(answerFret(q, opts)!) : 'lit now'}.`,
    });
    pause.current = setTimeout(
      () => {
        setShown(null);
        setQ(nextQuestion(all, getMastery(), q.skill));
      },
      ok ? 260 : MISS_MS,
    );
  };
  const placeWord = (f: number) => (f === 0 ? 'the open string' : inst.family === 'bowed' ? placeName(inst.family, f) : `at ${placeName(inst.family, f)}`);

  const marks: Mark[] = shown && shown.string !== null && shown.fret !== null && q ? [{ string: shown.string, fret: shown.fret, role: shown.ok ? 'root' : 'tapped', label: name(q.pc) }] : [];
  const display: Display = { title: '', subtitle: '', legend: [], marks, muted: [], range: null, focusText: '' };
  const total = score.right + score.wrong;

  return (
    <section className="trainer" aria-labelledby="focus-title">
      <header className="trainer__head">
        <h1 id="focus-title" className="trainer__ask">
          {phase === 'on' && q ? (
            <>
              Find <strong>{typeset(name(q.pc))}</strong>
              {q.string !== null && (
                <> on string {strings.length - q.string} <span className="trainer__open">(open {typeset(name(strings[q.string]))})</span></>
              )}
            </>
          ) : phase === 'over' ? (
            `${score.right} right in a minute`
          ) : (
            'Find the note'
          )}
        </h1>
        <button className="btn btn--ghost btn--sm" onClick={() => dispatch({ type: 'set', patch: { training: false } })}>
          {phase === 'on' ? 'End game' : 'Close'}
        </button>
      </header>

      {phase === 'on' ? (
        <p className="trainer__status">
          <span className="trainer__num" role="timer">{left} s</span>
          <span className="trainer__num">{score.right} right</span>
          <span className="trainer__num">{score.wrong} missed</span>
          <span className={shown && !shown.ok ? 'trainer__said trainer__said--miss' : 'trainer__said'} role="status">{shown?.said ?? ''}</span>
        </p>
      ) : (
        <div className="trainer__intro">
          {phase === 'over' ? (
            <>
              <p>
                {total > 0 ? `${Math.round((score.right / total) * 100)}% of ${total}. ` : 'No answers this time. '}
                {newBest ? `Your best on ${inst.name.toLowerCase()} so far.` : `Your best is ${kept.best[state.instrument] ?? 0}.`}
              </p>
              {missed.length > 0 && <p>These will come back sooner: {missed.slice(0, 5).map((m) => m.label.replace(/^Find /, '').replace(/ \(.*\)$/, '')).join('; ')}.</p>}
            </>
          ) : (
            <p>
              The app names a note and you {strung ? `tap where it is, on the string it names, within the first ${reachOf(state.instrument, opts.frets)} ${stepWord(inst.family)}s` : 'press any key with that name'}. You have one minute. Notes you miss come back more often.
            </p>
          )}
          <div className="trainer__go">
            <button ref={go} className="btn btn--primary" onClick={start}>{phase === 'over' ? 'Play again' : 'Start'}</button>
            <label className="check">
              <input
                type="checkbox"
                checked={!kept.naturals}
                onChange={(e) => {
                  const next = { ...kept, naturals: !e.target.checked };
                  setKept(next);
                  keep(next);
                }}
              />
              <span>Include sharps and flats</span>
            </label>
          </div>
        </div>
      )}

      <Wrap orientation={orientation}>
        {strung ? (
          <Fretboard display={display} orientation={orientation} interactive={phase === 'on'} hideNames selected={[]} frets={Math.min(12, opts.frets)} onTap={(s, f) => answer(strings[s] + f, s, f)} />
        ) : (
          <Keyboard
            lo={48}
            hi={83}
            accidentals={state.accidentals}
            height={170}
            octaveNames={false}
            hideNames
            label="Piano"
            lit={new Map(shown && q ? Array.from({ length: 36 }, (_, i) => 48 + i).filter((m) => mod12(m) === q.pc).map((m) => [m, true as const]) : [])}
            onPress={(m) => {
              strum([m], { gapMs: 0 });
              answer(m, null, null);
            }}
          />
        )}
      </Wrap>
    </section>
  );
}

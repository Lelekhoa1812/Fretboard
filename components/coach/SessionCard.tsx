'use client';

import { useEffect, useMemo, useReducer, useRef } from 'react';
import { parseChordSymbol } from '@/lib/theory/chords';
import { parseNote, pc } from '@/lib/theory/notes';
import { getTuning } from '@/lib/theory/instruments';
import { click, now, strum } from '@/lib/audio/synth';
import { logEvent, markActive } from '@/lib/progress/store';
import { recordAnswers } from '@/lib/progress/mastery';
import type { Quiz } from '@/lib/quiz/generate';
import { clockReducer, KIND_LABEL, mmss, startClock } from '@/lib/practice/session';
import { typeset } from '../Typeset';
import { useShell } from '../shell';
import { useWorkbench } from '../state';
import { QuizCard } from './QuizCard';
import { ChordCheck } from './ChordCheck';
import { ChangesCard } from './ChangesCard';
import { RhythmPlayer, voiceChords, type Rhythm } from './RhythmPlayer';
import { useKeepAwake } from '@/lib/device';

export interface SessionBlock {
  kind: string;
  title: string;
  minutes: number;
  instructions: string;
  chord?: string;
  chords?: string[];
  root?: string;
  scale?: string;
  groove?: string;
  bpm?: number;
  quiz?: string;
}
export interface Session {
  title: string;
  level: string;
  minutes: number;
  blocks: SessionBlock[];
}

/**
 * A guided practice session in the chat: timed blocks run one after another
 * like a teacher's lesson plan, each opening the tool it needs.
 */
export function SessionCard({ session, extras, onSend, interactive }: { session: Session; extras: Array<{ rhythm?: Rhythm; quiz?: Quiz }>; onSend: (t: string) => void; interactive: boolean }) {
  const minutes = useMemo(() => session.blocks.map((b) => b.minutes), [session.blocks]);
  const [clock, dispatchClock] = useReducer(clockReducer(minutes), minutes, startClock);
  const { state, dispatch } = useWorkbench();
  const { revealNeck } = useShell();
  const logged = useRef(false);
  const started = clock.running || clock.spent.some((x) => x > 0) || clock.idx > 0;
  const block = session.blocks[clock.idx];
  const extra = extras[clock.idx] ?? {};

  useKeepAwake(clock.running);

  // A timer, not rAF: it keeps time with the window covered.
  useEffect(() => {
    if (!clock.running) return;
    let last = Date.now();
    const id = setInterval(() => {
      const t = Date.now();
      dispatchClock({ type: 'tick', seconds: (t - last) / 1000 });
      last = t;
      markActive();
    }, 250);
    return () => clearInterval(id);
  }, [clock.running]);

  // A soft two-click chime when a block changes while running.
  const prevIdx = useRef(clock.idx);
  useEffect(() => {
    if (prevIdx.current !== clock.idx && clock.running) {
      const t = now();
      click(t, true);
      click(t + 0.18, true);
    }
    prevIdx.current = clock.idx;
  }, [clock.idx, clock.running]);

  useEffect(() => {
    if (!clock.done || logged.current) return;
    logged.current = true;
    const secs = clock.spent.reduce((a, b) => a + b, 0);
    if (secs < 30) return; // skipped through: nothing practised to record
    const practised = Math.max(1, Math.round(secs / 60));
    logEvent({ type: 'session', title: session.title, minutes: practised, blocks: session.blocks.length, finished: clock.spent.filter((x, i) => x >= minutes[i] * 60 * 0.8).length });
  }, [clock.done, clock.spent, minutes, session]);

  const show = () => {
    if (!block) return;
    if (block.chord) {
      const c = parseChordSymbol(block.chord);
      if (!c) return;
      const v = voiceChords([c], getTuning(state.instrument, state.tuning), state.frets)[0];
      dispatch({ type: 'set', patch: { view: 'chords', rootPc: pc(c.root), chordQuality: c.quality.id, voicingId: v?.id ?? null, range: null, caption: `${session.title}: ${block.title}`, coachNotes: null } });
      if (v) strum(v.notes.map((n) => n.midi));
    } else if (block.scale && block.root) {
      const r = parseNote(block.root);
      if (!r) return;
      dispatch({ type: 'set', patch: { view: 'scales', rootPc: pc(r), scaleType: block.scale, voicingId: null, range: null, caption: `${session.title}: ${block.title}`, coachNotes: null } });
    } else return;
    revealNeck();
  };

  // Put the block's chord or scale on the fretboard as it starts.
  const shown = useRef(-1);
  useEffect(() => {
    if (!started || clock.done || shown.current === clock.idx) return;
    shown.current = clock.idx;
    if (block?.chord || (block?.scale && block?.root)) show();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clock.idx, started, clock.done]);

  const total = minutes.reduce((a, b) => a + b, 0) * 60;
  const elapsed = minutes.slice(0, clock.idx).reduce((a, b) => a + b, 0) * 60 + (minutes[clock.idx] ?? 0) * 60 - clock.left;
  const practisedMin = Math.round(clock.spent.reduce((a, b) => a + b, 0) / 60);

  return (
    <section className="session" aria-label={`Practice session: ${session.title}`}>
      <header className="session__head">
        <div>
          <p className="session__kicker">Practice session · {session.minutes} min · {session.level.charAt(0).toUpperCase() + session.level.slice(1)}</p>
          <h3 className="session__title">{typeset(session.title)}</h3>
        </div>
        {started && !clock.done && (
          <p className="session__time" aria-live="off">
            <span className="session__left">{mmss(clock.left)}</span>
            <span className="session__of">block {clock.idx + 1} of {session.blocks.length}</span>
          </p>
        )}
      </header>

      <ol className="session__blocks" aria-label="Blocks">
        {session.blocks.map((b, i) => (
          <li key={i} className={`session__block ${i === clock.idx && started && !clock.done ? 'is-current' : ''} ${clock.done || i < clock.idx ? 'is-past' : ''}`} aria-current={i === clock.idx && started && !clock.done ? 'step' : undefined}>
            <span className="session__kind">{KIND_LABEL[b.kind] ?? b.kind}</span>
            <span className="session__btitle">{typeset(b.title)}</span>
            <span className="session__mins">{b.minutes} min</span>
          </li>
        ))}
      </ol>
      <div className="session__bar" role="progressbar" aria-label="Session progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((elapsed / total) * 100)}>
        <span style={{ width: `${Math.min(100, (clock.done ? 1 : elapsed / total) * 100)}%` }} />
      </div>

      {!started && (
        <div className="session__actions">
          <button className="btn btn--primary" onClick={() => dispatchClock({ type: 'start' })}>
            Start the session
          </button>
          <p className="session__hint">Each block runs on a timer and opens what you need. Pause any time.</p>
        </div>
      )}

      {started && !clock.done && block && (
        <div className="session__now">
          <p className="session__instr">{typeset(block.instructions)}</p>
          {(block.chord || (block.scale && block.root)) && (
            <button className="link" onClick={show}>
              {block.chord ? `Show ${parseChordSymbol(block.chord)?.label ?? block.chord} on the fretboard` : 'Show the scale on the fretboard'}
            </button>
          )}
          {block.kind === 'changes' && block.chords?.length === 2 && <ChangesCard key={clock.idx} chords={block.chords as [string, string]} onAsk={onSend} interactive={interactive} />}
          {block.kind !== 'changes' && block.chord && state.instrument !== 'bass4' && state.instrument !== 'bass5' && <ChordCheck key={clock.idx} chords={[block.chord]} onAsk={onSend} />}
          {extra.rhythm && <RhythmPlayer key={clock.idx} rhythm={extra.rhythm} compact />}
          {extra.quiz && <QuizCard key={clock.idx} quiz={extra.quiz} onDone={() => dispatchClock({ type: 'next' })} record={recordAnswers} interactive />}
          <div className="session__controls">
            {clock.running ? (
              <button className="btn btn--secondary btn--sm" onClick={() => dispatchClock({ type: 'pause' })}>Pause</button>
            ) : (
              <button className="btn btn--primary btn--sm" onClick={() => dispatchClock({ type: 'start' })}>Resume</button>
            )}
            <button className="btn btn--secondary btn--sm" onClick={() => dispatchClock({ type: 'extend', seconds: 60 })}>+1 min</button>
            {clock.idx > 0 && <button className="btn btn--secondary btn--sm" onClick={() => dispatchClock({ type: 'back' })}>Back</button>}
            <button className="btn btn--secondary btn--sm" onClick={() => dispatchClock({ type: 'next' })}>
              {clock.idx + 1 < session.blocks.length ? 'Next block' : 'Finish'}
            </button>
            {interactive && (
              <button className="link" onClick={() => { dispatchClock({ type: 'pause' }); onSend(`I'm on "${block.title}" in my practice session and I'm stuck. Can you help?`); }}>
                Stuck? Ask the coach
              </button>
            )}
          </div>
        </div>
      )}

      {clock.done && (
        <div className="session__done" role="status">
          <p>
            <strong>Session done.</strong> {practisedMin < 1 ? 'You skipped through the blocks; start again whenever you are ready.' : `You practised ${practisedMin} ${practisedMin === 1 ? 'minute' : 'minutes'} across ${session.blocks.length} blocks.`}
          </p>
          <div className="session__controls">
            {interactive && (
              <button className="btn btn--primary btn--sm" onClick={() => onSend(`I finished the practice session "${session.title}" (${practisedMin} minutes). ${session.blocks.map((b, i) => `${b.title}: ${Math.round(clock.spent[i] / 60)} of ${b.minutes} min`).join('; ')}. What should I work on next time?`)}>
                Tell the coach how it went
              </button>
            )}
            <button className="btn btn--secondary btn--sm" onClick={() => dispatchClock({ type: 'back' })}>Back to the last block</button>
          </div>
        </div>
      )}
    </section>
  );
}

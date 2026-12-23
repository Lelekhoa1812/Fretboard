'use client';

import { useEffect, useRef, useState } from 'react';
import { nextNote, readingPool, sameNote, writtenShift, type ReadLevel, type ReadNote } from '@/lib/practice/reading';
import { LETTERS, noteLabel, type Letter } from '@/lib/theory/notes';
import { INSTRUMENT_BY_ID } from '@/lib/theory/instruments';
import { loadVoice, playNote, voiceReady } from '@/lib/audio/synth';
import { markActive } from '@/lib/progress/store';
import { useWorkbench } from '../state';
import { Staff } from './Staff';

const ROUND = 20;

/** Name the note on the staff, twenty at a time. */
export function ReadingDrill() {
  const { state } = useWorkbench();
  const instrument = state.instrument;
  const inst = INSTRUMENT_BY_ID.get(instrument as never);
  const [level, setLevel] = useState<ReadLevel>('easy');
  const [note, setNote] = useState<ReadNote | null>(null);
  const [acc, setAcc] = useState<-1 | 0 | 1>(0);
  const [score, setScore] = useState({ done: 0, first: 0, seconds: 0 });
  const [wrong, setWrong] = useState<string | null>(null);
  const [last, setLast] = useState('');
  const missed = useRef<ReadNote[]>([]);
  const since = useRef(0);
  const answers = useRef<HTMLDivElement>(null);

  const end = () => {
    setNote(null);
    setWrong(null);
    setAcc(0);
  };
  // Another instrument or level is another set of notes.
  useEffect(() => {
    end();
    setLast('');
  }, [instrument, level]);
  useEffect(() => {
    if (note && score.done === 0) answers.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [note === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = () => {
    if (inst) void loadVoice(inst.voice);
    missed.current = [];
    setScore({ done: 0, first: 0, seconds: 0 });
    setWrong(null);
    setLast('');
    setAcc(0);
    since.current = performance.now();
    setNote(nextNote(readingPool(instrument, level), null, []));
  };

  const answer = (letter: Letter) => {
    if (!note) return;
    markActive();
    const given = letter + (acc > 0 ? '♯' : acc < 0 ? '♭' : '');
    setAcc(0);
    if (letter !== note.letter || acc !== note.acc) {
      setWrong(given);
      if (!missed.current.some((n) => sameNote(n, note))) missed.current.push(note);
      return;
    }
    if (inst && voiceReady(inst.voice)) playNote(note.midi - writtenShift(instrument), { voice: inst.voice, duration: 0.8 });
    const first = !wrong;
    // A time away from the screen is not reading time.
    const took = Math.min(30, (performance.now() - since.current) / 1000);
    const now = { done: score.done + 1, first: score.first + (first ? 1 : 0), seconds: score.seconds + took };
    setScore(now);
    setWrong(null);
    if (now.done === ROUND) {
      setLast(`${now.first} of ${ROUND} right first time, ${(now.seconds / ROUND).toFixed(1)} seconds a note.`);
      return end();
    }
    since.current = performance.now();
    setNote(nextNote(readingPool(instrument, level), note, missed.current));
  };

  return (
    <section
      className="reading"
      aria-labelledby="reading-h"
      onKeyDown={(e) => {
        if (!note || e.metaKey || e.ctrlKey || e.altKey || (e.target as HTMLElement).tagName === 'SELECT') return;
        const key = e.key.toUpperCase();
        if (level === 'sharps' && (e.key === '#' || e.key === '-')) {
          e.preventDefault();
          setAcc(e.key === '#' ? 1 : -1);
        } else if ((LETTERS as readonly string[]).includes(key)) {
          e.preventDefault();
          answer(key as Letter);
        }
      }}
    >
      <h3 id="reading-h" className="section-h">Read the note</h3>
      <p className="practice__note">
        Name the note on the staff, in the clef your music uses.{writtenShift(instrument) ? ' As in printed music, it sounds an octave below where it is written.' : ''}
      </p>
      <div className="reading__set">
        <label className="field field--inline">
          <span className="field__label">Notes</span>
          <select className="select select--sm" value={level} onChange={(e) => setLevel(e.target.value as ReadLevel)}>
            <option value="easy">On the staff</option>
            <option value="ledger">With ledger lines</option>
            <option value="sharps">With sharps and flats</option>
          </select>
        </label>
        <button className={`btn btn--sm ${note ? 'btn--secondary' : 'btn--primary'}`} onClick={note ? end : start}>
          {note ? 'Stop' : last ? 'Another round' : 'Start'}
        </button>
      </div>
      {note && (
        <>
          <Staff note={note} />
          {level === 'sharps' && (
            <div className="reading__acc" role="group" aria-label="Sharp or flat">
              {([-1, 1] as const).map((a) => (
                <button key={a} className="reading__key" aria-pressed={acc === a} onClick={() => setAcc(acc === a ? 0 : a)}>
                  {a > 0 ? '♯' : '♭'}
                </button>
              ))}
            </div>
          )}
          <div className="reading__keys" ref={answers} role="group" aria-label="Name the note">
            {['C', 'D', 'E', 'F', 'G', 'A', 'B'].map((l) => (
              <button key={l} className="reading__key" onClick={() => answer(l as Letter)}>
                {l}
              </button>
            ))}
          </div>
        </>
      )}
      <p className="reading__status" role="status">
        {note
          ? `${wrong ? `Not ${wrong}: it is ${noteLabel(note)}. ` : ''}Note ${score.done + 1} of ${ROUND}.`
          : last}
      </p>
    </section>
  );
}

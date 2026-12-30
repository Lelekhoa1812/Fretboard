'use client';

import { offBy, type StringReading, type TuneString } from '@/lib/audio/tuner';
import { noteFromPc, noteLabel, type AccidentalPreference } from '@/lib/theory/notes';
import { Strobe } from './TunerArt';

export const noteName = (midi: number, accidentals: AccidentalPreference) => noteLabel(noteFromPc(midi % 12, accidentals));
const octaveOf = (midi: number) => Math.floor(midi / 12) - 1;

/** The open strings as the instrument lists them: tap one to tune it and hear its note. */
export function StringRow({
  targets,
  accidentals,
  current,
  sounding,
  done,
  onPick,
}: {
  targets: TuneString[];
  accidentals: AccidentalPreference;
  /** The string being tuned or heard. */
  current: number | null;
  sounding: number | null;
  done: number[];
  onPick: (i: number) => void;
}) {
  return (
    <div className="tstrings" role="group" aria-label="Strings: tap one to tune it and hear its note" style={{ '--strings': targets.length } as React.CSSProperties}>
      {targets.map((s, i) => {
        const name = noteName(s.midi, accidentals);
        const num = targets.length - i;
        const ok = done.includes(i);
        return (
          <button
            key={i}
            className={`tstring${current === i ? ' tstring--current' : ''}${ok ? ' tstring--ok' : ''}`}
            aria-pressed={sounding === i}
            aria-current={current === i || undefined}
            aria-label={`Play ${name}${octaveOf(s.midi)}, string ${num}${ok ? ', in tune' : ''}`}
            onClick={() => onPick(i)}
          >
            <span className="tstring__note">
              {name}
              <sub>{octaveOf(s.midi)}</sub>
            </span>
            <span className="tstring__num" aria-hidden>
              {ok ? (
                '✓'
              ) : (
                <>
                  <span className="tstring__word">String </span>
                  {num}
                </>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** The measurement under the coach's words: note, needle, strobe and the numbers. */
export function StringNeedle({
  targets,
  accidentals,
  picked,
  reading,
  live,
}: {
  targets: TuneString[];
  accidentals: AccidentalPreference;
  picked: number | null;
  reading: StringReading | null;
  /** The reading is of what is sounding now, not of the last pluck. */
  live: boolean;
}) {
  const index = reading?.index ?? picked;
  if (index === null || index === undefined) return null;
  const target = targets[index];
  const name = noteName(target.midi, accidentals);
  // A note that is plainly another string says nothing about this one.
  const measured = reading && reading.soundsLike === null ? reading : null;
  const cents = measured?.cents ?? 0;
  return (
    <div className={`tuner${measured?.state === 'in' ? ' tuner--ok' : ''}${measured && !live ? ' tuner--stale' : ''}`}>
      <p className="tuner__note">
        {name}
        <sub>{octaveOf(target.midi)}</sub>
      </p>
      <div className="tuner__scale" role="meter" aria-valuemin={-50} aria-valuemax={50} aria-valuenow={Math.max(-50, Math.min(50, cents))} aria-label={`Cents from ${name}`}>
        {[-50, -25, 0, 25, 50].map((c) => (
          <span key={c} className="tuner__tick" style={{ left: `${50 + c}%` }} />
        ))}
        {measured && <span className="tuner__needle" style={{ left: `${50 + Math.max(-50, Math.min(50, cents))}%` }} />}
      </div>
      <Strobe cents={measured && live ? cents : null} />
      <p className="tuner__ends" aria-hidden>
        <span>Flat</span>
        <span>Sharp</span>
      </p>
      <p className="tuner__read">
        {measured ? `${offBy(cents)} · ` : ''}aiming for {target.hz.toFixed(1)} Hz
      </p>
    </div>
  );
}

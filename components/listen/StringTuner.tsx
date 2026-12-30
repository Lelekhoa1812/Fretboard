'use client';

import { dialAngle, DIAL_SWEEP, IN_TUNE_CENTS, offBy, type StringReading, type TuneString } from '@/lib/audio/tuner';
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

/** A point on the dial, `deg` from straight up. */
const at = (deg: number, r: number) => {
  const a = (deg * Math.PI) / 180;
  return `${(150 + r * Math.sin(a)).toFixed(1)} ${(150 - r * Math.cos(a)).toFixed(1)}`;
};
const arc = (from: number, to: number) => `M${at(from, 122)}A122 122 0 0 1 ${at(to, 122)}`;

/** The measurement under the coach's words: dial, strobe and the numbers. */
export function StringDial({
  targets,
  accidentals,
  picked,
  reading,
  live,
  sounding,
  onHear,
}: {
  targets: TuneString[];
  accidentals: AccidentalPreference;
  picked: number | null;
  reading: StringReading | null;
  /** The reading is of what is sounding now, not of the last pluck. */
  live: boolean;
  sounding: boolean;
  /** Plays the note being aimed for. */
  onHear: (i: number) => void;
}) {
  const index = reading?.index ?? picked;
  if (index === null || index === undefined) return null;
  const target = targets[index];
  const name = noteName(target.midi, accidentals);
  // A note that is plainly another string says nothing about this one.
  const measured = reading && reading.soundsLike === null ? reading : null;
  const cents = measured?.cents ?? 0;
  return (
    <div className={`dial${measured?.state === 'in' ? ' dial--ok' : ''}${measured && !live ? ' dial--stale' : ''}`}>
      <div className="dial__face">
        <div role="meter" aria-valuemin={-50} aria-valuemax={50} aria-valuenow={Math.max(-50, Math.min(50, cents))} aria-label={`Cents from ${name}`}>
          <svg viewBox="0 4 300 156" aria-hidden>
            <path className="dial__track" d={arc(-DIAL_SWEEP, DIAL_SWEEP)} />
            <path className="dial__zone" d={arc(dialAngle(-IN_TUNE_CENTS), dialAngle(IN_TUNE_CENTS))} />
            {[-50, -30, -15, 0, 15, 30, 50].map((c) => (
              <path key={c} className="dial__tick" d={`M${at(dialAngle(c), 114)}L${at(dialAngle(c), 130)}`} />
            ))}
            {measured && (
              <g className="dial__needle" style={{ transform: `rotate(${dialAngle(cents)}deg)` }}>
                <path d="M150 52V16" />
                <circle cx="150" cy="16" r="7" />
              </g>
            )}
          </svg>
        </div>
        <button className="dial__note" onClick={() => onHear(index)} aria-pressed={sounding} aria-label={`Hear ${name}${octaveOf(target.midi)}, ${target.hz.toFixed(1)} hertz`}>
          <span className="dial__name">
            {name}
            <sub>{octaveOf(target.midi)}</sub>
          </span>
          <span className="dial__hear">{sounding ? 'Playing…' : 'Tap to hear'}</span>
        </button>
      </div>
      <Strobe cents={measured && live ? cents : null} />
      <p className="dial__ends" aria-hidden>
        <span>Flat: tighten</span>
        <span className="dial__read">{measured ? offBy(cents) : `${target.hz.toFixed(1)} Hz`}</span>
        <span>Sharp: loosen</span>
      </p>
    </div>
  );
}

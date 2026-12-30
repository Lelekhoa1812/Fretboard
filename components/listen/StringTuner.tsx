'use client';

import { adviceFor, offBy, type StringReading, type TuneString } from '@/lib/audio/tuner';
import { noteFromPc, noteLabel, type AccidentalPreference } from '@/lib/theory/notes';

const noteName = (midi: number, accidentals: AccidentalPreference) => noteLabel(noteFromPc(midi % 12, accidentals));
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

/** How far the string is from its target, and which way to turn. */
export function StringNeedle({
  targets,
  accidentals,
  family,
  picked,
  reading,
}: {
  targets: TuneString[];
  accidentals: AccidentalPreference;
  family: 'fretted' | 'bowed';
  picked: number | null;
  reading: StringReading | null;
}) {
  const index = reading?.index ?? picked;
  const verb = family === 'bowed' ? 'Bow' : 'Pluck';
  if (index === null || index === undefined) return <p className="heard__wait">{verb} any open string…</p>;
  const target = targets[index];
  const name = noteName(target.midi, accidentals);
  const cents = reading?.cents ?? 0;
  const ok = reading?.state === 'in';
  const other = reading?.soundsLike ?? null;
  return (
    <div className={`tuner${ok ? ' tuner--ok' : ''}`}>
      <p className="tuner__note">
        {name}
        <sub>{octaveOf(target.midi)}</sub>
      </p>
      <div className="tuner__scale" role="meter" aria-valuemin={-50} aria-valuemax={50} aria-valuenow={Math.max(-50, Math.min(50, cents))} aria-label={`Cents from ${name}`}>
        {[-50, -25, 0, 25, 50].map((c) => (
          <span key={c} className="tuner__tick" style={{ left: `${50 + c}%` }} />
        ))}
        {reading && <span className="tuner__needle" style={{ left: `${50 + Math.max(-50, Math.min(50, cents))}%` }} />}
      </div>
      <p className="tuner__ends" aria-hidden>
        <span>Flat</span>
        <span>Sharp</span>
      </p>
      <p className="tuner__advice" aria-live="polite">
        {/* A note that is plainly another string is never a reason to turn this one. */}
        {other !== null ? `That sounds like string ${targets.length - other}, not this one` : reading ? adviceFor(cents, family) : `${verb} the ${name} string`}
      </p>
      <p className="tuner__read">
        {other !== null
          ? `${verb} string ${targets.length - index}, or tap the string you are tuning.`
          : reading
            ? `${offBy(cents)} · aiming for ${target.hz.toFixed(1)} Hz`
            : `Aiming for ${target.hz.toFixed(1)} Hz`}
      </p>
    </div>
  );
}

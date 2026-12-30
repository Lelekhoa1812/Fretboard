'use client';

import { strumSummary, type StringCheck } from '@/lib/audio/strum';
import { offBy } from '@/lib/audio/tuner';

export type StrumPhase =
  | { at: 'waiting'; missed: boolean }
  | { at: 'ringing' }
  | { at: 'done'; checks: StringCheck[] };

/** Six strings and a pick that keeps sweeping down across them: "do this now". */
function StrumArt({ ringing, count }: { ringing: boolean; count: number }) {
  return (
    <svg className={`strum__art${ringing ? ' strum__art--ringing' : ''}`} viewBox="0 0 220 110" aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <path key={i} className="strum__string" style={{ '--i': i, strokeWidth: 3 - (i * 2) / count } as React.CSSProperties} d={`M10 ${16 + (i * 78) / Math.max(1, count - 1)}H210`} />
      ))}
      <path className="strum__pick" d="M98 4h24q4 0 2 5l-12 19q-2 3-4 0l-12-19q-2-5 2-5z" />
    </svg>
  );
}

/** One strum of the open strings, and what was heard of each. */
export function StrumCheck({
  phase,
  names,
  onAgain,
  onTune,
  onClose,
}: {
  phase: StrumPhase;
  /** What to call each string, lowest position first. */
  names: string[];
  onAgain: () => void;
  onTune: (i: number) => void;
  onClose: () => void;
}) {
  if (phase.at !== 'done') {
    const ringing = phase.at === 'ringing';
    return (
      <div className="strum">
        <p className="strum__title" aria-live="polite">{ringing ? 'Let them ring…' : 'Strum all the open strings once'}</p>
        <p className="strum__detail">
          {ringing ? 'Listening to every string.' : phase.missed ? 'That was too faint. Try a firmer strum.' : 'Fret nothing, then let them ring for two seconds.'}
        </p>
        <StrumArt ringing={ringing} count={names.length} />
        {ringing && <span className="strum__timer" aria-hidden />}
        <button className="btn btn--ghost btn--sm" onClick={onClose}>Cancel</button>
      </div>
    );
  }
  const { good, title, detail } = strumSummary(phase.checks, names);
  const first = phase.checks.find((c) => c.state === 'off');
  return (
    <div className={`strum strum--done${good ? ' strum--good' : ''}`}>
      <p className="strum__title" aria-live="polite">{title}</p>
      <p className="strum__detail">{detail}</p>
      <ul className="strum__list">
        {phase.checks.map((c, i) => (
          <li key={c.index} className={`strum__row strum__row--${c.state}`} style={{ '--i': i } as React.CSSProperties}>
            <span className="strum__mark" aria-hidden>
              {c.state === 'ok' ? '✓' : c.state === 'off' ? (c.cents! < 0 ? '▲' : '▼') : c.state === 'silent' ? '–' : '≈'}
            </span>
            <span className="strum__name">{names[c.index]}</span>
            <span className="strum__verdict">
              {c.state === 'ok'
                ? 'In tune'
                : c.state === 'off'
                  ? `${offBy(c.cents!)}: ${c.cents! < 0 ? 'tighten' : 'loosen'}`
                  : c.state === 'silent'
                    ? 'Not heard'
                    : 'No clash heard'}
            </span>
            {c.state !== 'ok' && (
              <button className="link" onClick={() => onTune(c.index)} aria-label={`Tune the ${names[c.index]} string`}>
                {c.state === 'off' ? 'Tune' : 'Pluck it'}
              </button>
            )}
          </li>
        ))}
      </ul>
      <div className="strum__actions">
        {first ? (
          <button className="btn btn--primary btn--sm" onClick={() => onTune(first.index)}>Tune the {names[first.index]} string</button>
        ) : (
          <button className="btn btn--primary btn--sm" onClick={onClose}>Done</button>
        )}
        <button className="btn btn--ghost btn--sm" onClick={onAgain}>Strum again</button>
      </div>
    </div>
  );
}

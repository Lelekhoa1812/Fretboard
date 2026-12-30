'use client';

import { useEffect, useRef } from 'react';
import type { Tip } from '@/lib/audio/tunecoach';

/** The coach's words, with an arrow that moves the way the pitch has to go. */
export function CoachCard({ tip, hold, children }: { tip: Tip; hold: number | null; children?: React.ReactNode }) {
  return (
    <div className={`tcoach tcoach--${tip.mood}`}>
      <span className="tcoach__icon" aria-hidden>
        <svg viewBox="0 0 40 40" width="40" height="40">
          <circle cx="20" cy="20" r="18" />
          {tip.mood === 'good' && tip.kind !== 'hold' ? (
            <path key="tick" className="tcoach__tick" d="M11.5 20.5l6 6 11-12" />
          ) : tip.way ? (
            <path key={tip.way} className={`tcoach__arrow tcoach__arrow--${tip.way}`} d={tip.way === 'up' ? 'M20 30V11M12 19l8-8 8 8' : 'M20 10v19M12 21l8 8 8-8'} />
          ) : (
            <path key="listen" className="tcoach__pulse" d="M12 18v4M16 14v12M20 17v6M24 11v18M28 17v6" />
          )}
        </svg>
      </span>
      <div className="tcoach__words">
        <p className="tcoach__title" aria-live="polite">{tip.title}</p>
        <p className="tcoach__detail">{tip.detail}</p>
      </div>
      {children && <div className="tcoach__actions">{children}</div>}
      {/* Fills while the string holds in tune; the tick follows when it is full. */}
      {tip.kind === 'hold' && hold !== null && <span key={hold} className="tcoach__hold" aria-hidden />}
    </div>
  );
}

/** The string being tuned: it shakes while it is heard and lies still and green once in tune. */
export function StringWave({ ringing, inTune, weight, level }: { ringing: boolean; inTune: boolean; weight: number; level: number }) {
  const swing = Math.max(0.35, Math.min(1, level * 2.5));
  return (
    <svg className={`vstring${ringing ? ' vstring--on' : ''}${inTune ? ' vstring--ok' : ''}`} viewBox="0 0 300 44" preserveAspectRatio="none" aria-hidden>
      <path className="vstring__rest" d="M4 22H296" />
      <g style={{ transform: `scaleY(${swing})`, transformOrigin: '150px 22px' }}>
        <path className="vstring__wave" style={{ strokeWidth: weight }} d={ringing ? 'M4 22Q150 -14 296 22' : 'M4 22Q150 22 296 22'} />
        <path className="vstring__wave vstring__wave--back" style={{ strokeWidth: weight }} d={ringing ? 'M4 22Q150 58 296 22' : 'M4 22Q150 22 296 22'} />
      </g>
      <circle cx="4" cy="22" r="3.5" />
      <circle cx="296" cy="22" r="3.5" />
    </svg>
  );
}

/**
 * Strobe stripes, as on a stage tuner: they drift left when flat, right when sharp, faster the
 * further off, and stand still when the note is exact.
 */
export function Strobe({ cents }: { cents: number | null }) {
  const bars = useRef<HTMLSpanElement>(null);
  const speed = useRef<number | null>(cents);
  speed.current = cents;
  const live = cents !== null;
  useEffect(() => {
    if (!live || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let offset = 0;
    let last: number | null = null;
    let frame = requestAnimationFrame(function move(now) {
      const c = Math.max(-50, Math.min(50, speed.current ?? 0));
      // Pixels a second: 1.6 for each cent, so a cent or two is a slow creep.
      if (last !== null) offset = (offset + c * 1.6 * Math.min(0.1, (now - last) / 1000) + 24) % 24;
      last = now;
      if (bars.current) bars.current.style.transform = `translateX(${offset - 24}px)`;
      frame = requestAnimationFrame(move);
    });
    return () => cancelAnimationFrame(frame);
  }, [live]);
  return (
    <div className={`strobe${live ? '' : ' strobe--idle'}${live && Math.abs(cents) <= 5 ? ' strobe--ok' : ''}`} aria-hidden>
      <span ref={bars} className="strobe__bars" />
    </div>
  );
}

const WIDTH = 240;
const ROW = 46;

/**
 * The head of the instrument seen from the front, with the peg for the string in hand lit. Lower
 * strings run up the left side from the nut, the rest down the right. The pegs are a second way
 * to pick a string; the string buttons above are the keyboard way.
 */
export function Headstock({
  family,
  labels,
  current,
  done,
  way,
  fine,
  leftHanded,
  onPick,
}: {
  family: 'fretted' | 'bowed';
  /** The note of each string, lowest position first. */
  labels: string[];
  current: number | null;
  done: number[];
  /** Which way the current string's pitch has to go. */
  way: 'up' | 'down' | null;
  /** Show the fine tuner: the last few cents on a bowed string. */
  fine: boolean;
  leftHanded: boolean;
  onPick: (i: number) => void;
}) {
  const n = labels.length;
  const left = Math.ceil(n / 2);
  const bowed = family === 'bowed';
  const top = bowed ? 70 : 32;
  const nut = top + (left - 1) * ROW + 48;
  const height = nut + 38;
  const mirror = leftHanded && !bowed;
  const x = (v: number) => (mirror ? WIDTH - v : v);
  const headHalf = bowed ? 28 : 44;
  const nutX = (i: number) => x((bowed ? 106 : 97) + (i * (bowed ? 28 : 46)) / Math.max(1, n - 1));
  const peg = (i: number) => {
    const onLeft = i < left;
    const y = top + (onLeft ? left - 1 - i : i - left) * ROW;
    const side = onLeft ? -1 : 1;
    return { y, post: x(120 + side * (bowed ? 16 : 30)), edge: x(120 + side * headHalf), button: x(120 + side * 68), label: x(120 + side * 101) };
  };
  return (
    <figure className={`headstock${done.length === n ? ' headstock--done' : ''}`}>
      <svg viewBox={`0 0 ${WIDTH} ${height}`} aria-hidden>
        {bowed ? (
          <>
            <path className="headstock__wood" d={`M92 ${nut}L96 44Q100 30 112 28L128 28Q140 30 144 44L148 ${nut}Z`} />
            <circle className="headstock__wood" cx="120" cy="24" r="18" />
            <path className="headstock__scroll" d="M120 24a5 5 0 1 1 6 6a10 10 0 1 1 2-14" />
          </>
        ) : (
          <path className="headstock__wood" d={`M90 ${nut}L76 16Q120 0 164 16L150 ${nut}Z`} />
        )}
        <path className="headstock__wood" d={`M${bowed ? 102 : 90} ${nut}h${bowed ? 36 : 60}v34h-${bowed ? 36 : 60}z`} />
        <path className="headstock__nut" d={`M${bowed ? 100 : 88} ${nut}h${bowed ? 40 : 64}`} />
        {labels.map((label, i) => {
          const p = peg(i);
          const on = current === i;
          const ok = done.includes(i);
          return (
            // ui-lint: ignore click-non-interactive — a pointer shortcut; the string buttons are the control
            <g key={i} style={{ '--i': i } as React.CSSProperties} className={`hpeg${on ? ' hpeg--on' : ''}${ok ? ' hpeg--ok' : ''}${on && way ? ' hpeg--turning' : ''}`} onClick={() => onPick(i)}>
              <path className="hpeg__string" style={{ strokeWidth: 1 + ((n - 1 - i) * 1.6) / Math.max(1, n - 1) }} d={`M${nutX(i)} ${height}V${nut}L${p.post} ${p.y}`} />
              <path className="hpeg__shaft" d={`M${p.edge} ${p.y}H${p.button}`} />
              <circle className="hpeg__post" cx={p.post} cy={p.y} r="4" />
              <rect className="hpeg__hit" x={Math.min(p.button, p.label) - 16} y={p.y - 21} width={Math.abs(p.button - p.label) + 32} height="42" />
              {bowed ? <circle className="hpeg__button" cx={p.button} cy={p.y} r="12" /> : <ellipse className="hpeg__button" cx={p.button} cy={p.y} rx="9" ry="13" />}
              {ok && <path className="hpeg__tick" d={`M${p.button - 5} ${p.y}l3.5 3.5 6.5-7`} />}
              <text className="hpeg__label" x={p.label} y={p.y + 5}>{label}</text>
              {on && way && (
                <path
                  key={way}
                  className={`hpeg__arrow hpeg__arrow--${way}`}
                  d={way === 'up' ? `M${p.button - 7} ${p.y - 17}l7-7 7 7` : `M${p.button - 7} ${p.y + 17}l7 7 7-7`}
                />
              )}
            </g>
          );
        })}
        {bowed && fine && way && (
          <g className={`finetuner finetuner--${way}`}>
            <circle cx="206" cy={nut + 4} r="11" />
            <path d={`M198 ${nut + 4}h16`} />
            {/* Clockwise tightens a fine tuner. */}
            <path className="finetuner__turn" d={way === 'up' ? `M190 ${nut}a16 16 0 0 1 27-9m1-7v8h-8` : `M222 ${nut}a16 16 0 0 0-27-9m-1-7v8h8`} />
            <text x="206" y={nut + 30}>fine tuner</text>
          </g>
        )}
      </svg>
      <figcaption>
        {bowed
          ? 'Peg: turn its top towards the scroll to tighten. Fine tuner: clockwise tightens.'
          : 'Usually a peg tightens anticlockwise, seen from its button. If the note goes the wrong way, I will say.'}
      </figcaption>
    </figure>
  );
}

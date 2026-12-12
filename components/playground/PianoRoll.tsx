'use client';

import { useEffect, useRef, type MouseEvent } from 'react';
import { isBlack } from '@/lib/theory/piano';
import { barBeats, midiName, trackColour, type PNote, type Score } from '@/lib/playground/score';

interface Props {
  score: Score;
  track: number;
  lo: number;
  hi: number;
  /** Length a new note gets, in beats. */
  length: number;
  beat: () => number;
  onChange: (notes: PNote[]) => void;
  onAudition: (midi: number) => void;
}

const STEP = 0.25; // the grid is in sixteenth notes
const CELL_W = 18;
const ROW_H = 14;
const LABEL_W = 40;

/**
 * Notes on a grid: time across in sixteenths, pitch up the side. Click an empty cell to write a
 * note of the chosen length (you hear it), click a note to remove it. Other tracks show faintly,
 * so parts can be written against each other.
 */
export function PianoRoll({ score, track, lo, hi, length, beat, onChange, onAudition }: Props) {
  const bar = barBeats(score.meter);
  const end = Math.max(bar * 4, Math.ceil((score.notes.reduce((e, n) => Math.max(e, n.start + n.dur), 0) + bar) / bar) * bar);
  const steps = Math.round(end / STEP);
  const rows = hi - lo + 1;
  const W = LABEL_W + steps * CELL_W;
  const H = rows * ROW_H;
  const yOf = (midi: number) => (hi - midi) * ROW_H;
  const xOf = (b: number) => LABEL_W + (b / STEP) * CELL_W;
  const colour = trackColour(score.tracks.findIndex((t) => t.id === track));
  const mine = score.notes.filter((n) => n.track === track);

  const onClick = (e: MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const y = ((e.clientY - r.top) / r.height) * H;
    if (x < LABEL_W) return;
    const midi = hi - Math.floor(y / ROW_H);
    const at = Math.floor((x - LABEL_W) / CELL_W) * STEP;
    const hit = mine.find((n) => n.midi === midi && n.start <= at + 1e-6 && at < n.start + n.dur - 1e-6);
    if (hit) onChange(score.notes.filter((n) => n !== hit));
    else {
      onChange([...score.notes, { midi, start: at, dur: length, track }]);
      onAudition(midi);
    }
  };

  // The play cursor, moved every frame without re-rendering the grid.
  const cursor = useRef<SVGLineElement>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const x = xOf(beat());
      cursor.current?.setAttribute('x1', String(x));
      cursor.current?.setAttribute('x2', String(x));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  return (
    <div className="roll-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="roll" onClick={onClick} role="img" aria-label={`Note grid for ${score.tracks.find((t) => t.id === track)?.name}: ${mine.length} notes. Click a cell to add a note, click a note to remove it.`}>
        {Array.from({ length: rows }, (_, i) => {
          const m = hi - i;
          return <rect key={m} x={LABEL_W} y={i * ROW_H} width={W - LABEL_W} height={ROW_H} className={isBlack(m) ? 'roll__row roll__row--black' : 'roll__row'} />;
        })}
        {Array.from({ length: steps + 1 }, (_, i) => {
          const b = i * STEP;
          const strong = Math.abs(b / bar - Math.round(b / bar)) < 1e-6;
          const beatLine = Math.abs(b - Math.round(b)) < 1e-6;
          return <line key={i} x1={xOf(b)} x2={xOf(b)} y1={0} y2={H} className={strong ? 'roll__bar' : beatLine ? 'roll__beat' : 'roll__step'} />;
        })}
        {Array.from({ length: rows }, (_, i) => {
          const m = hi - i;
          return m % 12 === 0 || i === 0 || i === rows - 1 ? (
            <text key={`l${m}`} x={LABEL_W - 5} y={i * ROW_H + ROW_H - 3} textAnchor="end" className={m % 12 === 0 ? 'roll__label roll__label--c' : 'roll__label'}>
              {midiName(m)}
            </text>
          ) : null;
        })}
        {score.notes
          .filter((n) => n.track !== track && n.midi >= lo && n.midi <= hi)
          .map((n, i) => (
            <rect key={`o${i}`} x={xOf(n.start) + 1} y={yOf(n.midi) + 2} width={Math.max(4, (n.dur / STEP) * CELL_W - 2)} height={ROW_H - 4} rx={3} className="roll__other" />
          ))}
        {mine
          .filter((n) => n.midi >= lo && n.midi <= hi)
          .map((n, i) => (
            <rect key={`n${i}`} x={xOf(n.start) + 1} y={yOf(n.midi) + 1} width={Math.max(4, (n.dur / STEP) * CELL_W - 2)} height={ROW_H - 2} rx={3} className="roll__note" style={{ fill: colour }}>
              <title>{`${midiName(n.midi)}, beat ${Math.round((n.start + 1) * 100) / 100}, ${n.dur} beat${n.dur === 1 ? '' : 's'}`}</title>
            </rect>
          ))}
        <line ref={cursor} x1={LABEL_W} x2={LABEL_W} y1={0} y2={H} className="roll__cursor" />
      </svg>
    </div>
  );
}

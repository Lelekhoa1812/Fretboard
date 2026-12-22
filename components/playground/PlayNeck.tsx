'use client';

import { useEffect, useRef, type PointerEvent } from 'react';
import { INSTRUMENT_BY_ID, getTuning, placeName } from '@/lib/theory/instruments';
import { mod12, noteFromPc, noteLabel, type AccidentalPreference } from '@/lib/theory/notes';
import { useWorkbench } from '../state';

interface Props {
  instrument: string;
  tuning: string;
  frets?: number;
  accidentals: AccidentalPreference;
  /** Positions sounding now ("string:fret") with a colour each. */
  lit?: Map<string, string>;
  /** Text in the middle of a pad ("string:fret"): a finger number. */
  labels?: Map<string, string>;
  /** The computer key that plays a pad ("string:fret"), printed in its top-left corner. */
  keyCaps?: Map<string, string>;
  /** Print each pad's note name in its bottom-right corner. */
  noteNames?: boolean;
  /** Width of one pad; smaller on a card. */
  cellWidth?: number;
  /** Height of one string's row; taller to play by touch. */
  rowHeight?: number;
  onPress: (midi: number, string: number, fret: number) => void;
  onRelease: (midi: number, string: number, fret: number) => void;
}

/**
 * A neck to play on: every string and fret is a pad. Press to sound the note, slide along a
 * string to change it, let go to stop it. High string on top, as in tab.
 */
export function PlayNeck({ instrument, tuning, frets = 12, accidentals, lit, labels, keyCaps, noteNames = false, cellWidth = 44, rowHeight = 34, onPress, onRelease }: Props) {
  const t = getTuning(instrument, tuning);
  const inst = INSTRUMENT_BY_ID.get(instrument as never);
  const n = t.strings.length;
  const cellW = cellWidth;
  const rowH = rowHeight;
  const nameW = 30;
  const W = nameW + (frets + 1) * cellW;
  const H = n * rowH + 22;
  const down = useRef<{ id: number; s: number; f: number } | null>(null);
  const midiOf = (s: number, f: number) => t.strings[s] + f;
  const rowOf = (s: number) => n - 1 - s;

  const press = (e: PointerEvent, s: number, f: number) => {
    e.preventDefault();
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    down.current = { id: e.pointerId, s, f };
    onPress(midiOf(s, f), s, f);
  };
  const enter = (e: PointerEvent, s: number, f: number) => {
    const d = down.current;
    if (!d || d.id !== e.pointerId || (d.s === s && d.f === f)) return;
    onRelease(midiOf(d.s, d.f), d.s, d.f);
    down.current = { id: e.pointerId, s, f };
    onPress(midiOf(s, f), s, f);
  };
  useEffect(() => {
    const up = () => {
      const d = down.current;
      if (!d) return;
      down.current = null;
      onRelease(midiOf(d.s, d.f), d.s, d.f);
    };
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  });

  const fretless = inst?.family === 'bowed';
  // A left-handed player's neck runs the other way, as on the fretboard: nut on the right.
  const lefty = useWorkbench().state.leftHanded;
  return (
    <div className="keys-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className={lefty ? 'playneck playneck--lefty' : 'playneck'} role="group" aria-label={`${inst?.name ?? 'Instrument'} ${fretless ? 'fingerboard to play: press a string anywhere along it.' : 'neck to play: press a string at a fret.'}`}>
        {t.strings.map((open, s) => (
          <g key={s}>
            <text x={4} y={rowOf(s) * rowH + rowH / 2 + 4} className="playneck__name" aria-hidden>
              {noteLabel(noteFromPc(mod12(open), accidentals))}
            </text>
            {Array.from({ length: frets + 1 }, (_, f) => {
              const key = `${s}:${f}`;
              const c = lit?.get(key);
              const midi = midiOf(s, f);
              return (
                <rect
                  key={f}
                  x={nameW + f * cellW + 1}
                  y={rowOf(s) * rowH + 1}
                  width={cellW - 2}
                  height={rowH - 2}
                  rx={5}
                  className={`playneck__pad${f === 0 ? ' playneck__pad--open' : ''}${c ? ' playneck__pad--lit' : ''}`}
                  style={c ? ({ '--lit': c } as React.CSSProperties) : undefined}
                  role="button"
                  tabIndex={-1}
                  aria-label={`${noteLabel(noteFromPc(mod12(open), accidentals))} string, ${placeName(inst?.family, f)}: ${noteLabel(noteFromPc(mod12(midi), accidentals))}`}
                  onPointerDown={(e) => press(e, s, f)}
                  onPointerEnter={(e) => enter(e, s, f)}
                />
              );
            })}
            {Array.from({ length: frets + 1 }, (_, f) => {
              const label = labels?.get(`${s}:${f}`);
              const key = keyCaps?.get(`${s}:${f}`);
              const isLit = lit?.has(`${s}:${f}`) ?? false;
              const left = nameW + f * cellW + 1;
              const right = nameW + (f + 1) * cellW - 1;
              const top = rowOf(s) * rowH + 1;
              const bottom = rowOf(s) * rowH + rowH - 1;
              if (!label && !key && !noteNames) return null;
              // The computer key sits top-left and the note bottom-right, so the middle stays free for a finger.
              return (
                <g key={`l${f}`} aria-hidden>
                  {key && (
                    <text x={left + 4} y={top + 11} textAnchor="start" className={`playneck__key${isLit ? ' playneck__key--lit' : ''}`}>
                      {key}
                    </text>
                  )}
                  {noteNames && (
                    <text x={right - 4} y={bottom - 5} textAnchor="end" className={`playneck__note${isLit ? ' playneck__note--lit' : ''}`}>
                      {noteLabel(noteFromPc(mod12(midiOf(s, f)), accidentals))}
                    </text>
                  )}
                  {label && (
                    <text x={nameW + f * cellW + cellW / 2} y={rowOf(s) * rowH + rowH / 2 + 4} textAnchor="middle" className={`playneck__label${isLit ? ' playneck__label--lit' : ''}`}>
                      {label}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        ))}
        {Array.from({ length: frets + 1 }, (_, f) => (
          <text key={f} x={nameW + f * cellW + cellW / 2} y={H - 6} textAnchor="middle" className={!fretless && [3, 5, 7, 9, 12, 15].includes(f) ? 'playneck__fret playneck__fret--dot' : 'playneck__fret'} aria-hidden>
            {f}
          </text>
        ))}
      </svg>
    </div>
  );
}

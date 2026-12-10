'use client';

import { useMemo } from 'react';
import type { Display, Mark } from '@/lib/display';
import { typesetInterval } from '@/lib/display';
import { INSTRUMENT_BY_ID, getTuning } from '@/lib/theory/instruments';
import { mod12, noteFromPc, noteLabel } from '@/lib/theory/notes';
import { useWorkbench } from './state';

interface Props {
  display: Display;
  orientation: 'horizontal' | 'vertical';
  onTap?: (string: number, fret: number) => void;
  interactive?: boolean;
}

/**
 * The neck, drawn like an engraved diagram: hairline frets, strings that
 * thicken toward the bass, and note-heads in place of dots. Filled heads are
 * chord tones, the blue head is the root, open heads are scale tones.
 */
export function Fretboard({ display, orientation, onTap, interactive }: Props) {
  const { state } = useWorkbench();
  const tuning = getTuning(state.instrument, state.tuning);
  const instrument = INSTRUMENT_BY_ID.get(state.instrument)!;
  const frets = Math.min(state.frets, instrument.maxFrets);
  const nStrings = tuning.strings.length;
  const vertical = orientation === 'vertical';

  // Fret positions follow the real rule of eighteen, softened so high frets stay tappable.
  const layout = useMemo(() => {
    const openZone = 40;
    const minCell = 46;
    const raw = Array.from({ length: frets }, (_, i) => Math.pow(2, -i / 12));
    const scale = minCell / raw[raw.length - 1];
    const widths = raw.map((r) => Math.max(minCell, Math.min(r * scale * 0.62, 96)));
    const xs = [openZone];
    for (const w of widths) xs.push(xs[xs.length - 1] + w);
    return { openZone, xs, length: xs[xs.length - 1] + 14 };
  }, [frets]);

  const stringGap = vertical ? 46 : 38;
  const margin = vertical ? 26 : 22;
  const across = margin * 2 + stringGap * (nStrings - 1);
  const along = layout.length;
  // A gutter before the open-string zone keeps string names clear of open-string note-heads.
  const G = 24;
  const W = vertical ? across + 28 : along + G + 16;
  const H = vertical ? along + G + 16 : across + 26;

  // In horizontal view the highest-pitched string sits on top (tab convention);
  // in vertical view the lowest string is on the left (chord-chart convention).
  const strPos = (s: number) => (vertical ? 28 + margin + s * stringGap : margin + (nStrings - 1 - s) * stringGap);
  const fretCenter = (f: number) => (f === 0 ? layout.openZone / 2 : (layout.xs[f - 1] + layout.xs[f]) / 2);
  const pt = (s: number, alongPos: number) => (vertical ? { x: strPos(s), y: alongPos + G } : { x: alongPos + G, y: strPos(s) });

  const markByKey = new Map(display.marks.map((m) => [`${m.string}:${m.fret}`, m]));
  const range = display.range;

  const label = (m: Mark) =>
    display.voicing && m.finger && state.labels === 'intervals'
      ? typesetInterval(m.interval ?? '')
      : state.labels === 'intervals' && m.interval
        ? typesetInterval(m.interval)
        : m.label;

  const stringName = (s: number) => noteLabel(noteFromPc(mod12(tuning.strings[s]), state.accidentals));

  return (
    <figure className={`neck neck--${orientation}`} aria-label={`${instrument.name} fretboard showing ${display.focusText}`}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        role="img"
        aria-hidden={interactive ? undefined : true}
        className="neck__svg"
      >
        {/* range shading */}
        {range && (
          <rect
            className="neck__range"
            {...(vertical
              ? { x: strPos(0) - 18, width: stringGap * (nStrings - 1) + 36, y: (range[0] === 0 ? 0 : layout.xs[range[0] - 1]) + G, height: layout.xs[Math.min(range[1], frets)] - (range[0] === 0 ? 0 : layout.xs[range[0] - 1]) }
              : { y: strPos(nStrings - 1) - 16, height: stringGap * (nStrings - 1) + 32, x: (range[0] === 0 ? 0 : layout.xs[range[0] - 1]) + G, width: layout.xs[Math.min(range[1], frets)] - (range[0] === 0 ? 0 : layout.xs[range[0] - 1]) })}
          />
        )}

        {/* inlay numbers */}
        {instrument.inlays
          .filter((f) => f <= frets)
          .map((f) => {
            const c = fretCenter(f) + G;
            return vertical ? (
              <text key={f} x={10} y={c + 4} className="neck__fretnum">{f}</text>
            ) : (
              <text key={f} x={c} y={H - 6} textAnchor="middle" className="neck__fretnum">{f}</text>
            );
          })}

        {/* frets */}
        {layout.xs.map((x, i) => {
          const a = strPos(0);
          const b = strPos(nStrings - 1);
          const p = x + G;
          return vertical ? (
            <line key={i} x1={a} x2={b} y1={p} y2={p} className={i === 0 ? 'neck__nut' : 'neck__fret'} />
          ) : (
            <line key={i} y1={a} y2={b} x1={p} x2={p} className={i === 0 ? 'neck__nut' : 'neck__fret'} />
          );
        })}

        {/* strings */}
        {tuning.strings.map((_, s) => {
          const weight = 0.7 + (1 - s / Math.max(1, nStrings - 1)) * 1.3;
          const p = strPos(s);
          return vertical ? (
            <line key={s} x1={p} x2={p} y1={G} y2={layout.length + G} strokeWidth={weight} className="neck__string" />
          ) : (
            <line key={s} y1={p} y2={p} x1={G} x2={layout.length + G} strokeWidth={weight} className="neck__string" />
          );
        })}

        {/* string names at the open end */}
        {tuning.strings.map((_, s) => {
          const muted = display.muted.includes(s);
          const p = pt(s, 0);
          return (
            <text key={`n${s}`} x={vertical ? p.x : 6} y={vertical ? 14 : p.y + 4} textAnchor={vertical ? 'middle' : 'start'} className={muted ? 'neck__muted' : 'neck__strname'}>
              {muted ? '×' : stringName(s)}
            </text>
          );
        })}

        {/* tap targets (notes view) */}
        {interactive &&
          tuning.strings.map((_, s) =>
            Array.from({ length: frets + 1 }, (_, f) => {
              const c = pt(s, fretCenter(f));
              const m = markByKey.get(`${s}:${f}`);
              const name = noteLabel(noteFromPc(mod12(tuning.strings[s] + f), state.accidentals));
              return (
                <rect
                  key={`t${s}:${f}`}
                  x={c.x - (vertical ? stringGap / 2 : 22)}
                  y={c.y - (vertical ? 22 : stringGap / 2)}
                  width={vertical ? stringGap : 44}
                  height={vertical ? 44 : stringGap}
                  className="neck__hit"
                  role="button"
                  tabIndex={0}
                  aria-pressed={m?.role === 'root'}
                  aria-label={`${stringName(s)} string, ${f === 0 ? 'open' : `fret ${f}`}: ${name}`}
                  onClick={() => onTap?.(s, f)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onTap?.(s, f);
                    }
                  }}
                />
              );
            }),
          )}

        {/* note-heads */}
        {display.marks.map((m) => {
          const c = pt(m.string, fretCenter(m.fret));
          const text = label(m);
          return (
            <g key={`${m.string}:${m.fret}:${m.role}`} className={`head head--${m.role}`} transform={`translate(${c.x} ${c.y})`} pointerEvents="none">
              <title>{`${m.label}${m.interval ? ` — ${typesetInterval(m.interval)}` : ''}${m.finger ? `, finger ${m.finger}` : ''}`}</title>
              <ellipse rx={15} ry={11.5} transform="rotate(-18)" className="head__shape" />
              <text y={4} textAnchor="middle" className="head__label" style={{ fontSize: text.length > 2 ? 10 : 12 }}>
                {text}
              </text>
              {m.finger ? (
                <text x={vertical ? 17 : 13} y={vertical ? -10 : -12} className="head__finger">{m.finger}</text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </figure>
  );
}

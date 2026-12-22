'use client';

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Display, Mark } from '@/lib/display';
import { typesetInterval } from '@/lib/display';
import { INSTRUMENT_BY_ID, getTuning } from '@/lib/theory/instruments';
import { mod12, noteFromPc, noteLabel } from '@/lib/theory/notes';
import { useWorkbench } from './state';
import { typesetSvg } from './Typeset';

interface Props {
  display: Display;
  orientation: 'horizontal' | 'vertical';
  onTap?: (string: number, fret: number) => void;
  interactive?: boolean;
  /** A game asks for the notes, so the cells do not say them. */
  hideNames?: boolean;
  /** Cells shown as chosen; by default the ones tapped in the notes view. */
  selected?: string[];
  /** Fewer frets than the setting. */
  frets?: number;
}

const OPEN_ZONE = 40;
/** Gutter before the open-string zone, so string names clear open-string heads. */
const G = 24;
const MIN_CELL = 34;
const MAX_CELL = 110;

/** Fret positions on a softened rule of eighteen, scaled so the neck fills `target` when it can. */
function layoutFor(frets: number, target: number | null) {
  const raw = Array.from({ length: frets }, (_, i) => Math.pow(2, -i / 12));
  const build = (minCell: number, k: number) => {
    const scale = minCell / raw[raw.length - 1];
    const widths = raw.map((r) => Math.max(minCell, Math.min(r * scale * 0.62 * k, MAX_CELL)));
    const xs = [OPEN_ZONE];
    for (const w of widths) xs.push(xs[xs.length - 1] + w);
    return { xs, length: xs[xs.length - 1] + 14 };
  };
  const natural = build(46, 1);
  if (!target) return natural;
  const avail = target - G - 16;
  if (natural.length > avail) {
    // shrink toward the minimum tappable cell
    for (let c = 45; c >= MIN_CELL; c--) {
      const l = build(c, 1);
      if (l.length <= avail) return l;
    }
    return build(MIN_CELL, 1);
  }
  // grow to fill the column
  let best = natural;
  for (let c = 47; c <= 80; c++) {
    const l = build(c, 1);
    if (l.length > avail) break;
    best = l;
  }
  return best;
}

/**
 * The neck, drawn like an engraved diagram: hairline frets, strings that
 * thicken toward the bass, and note-heads in place of dots. Filled heads are
 * chord tones; the root is blue and ringed; open heads are scale tones.
 */
export function Fretboard({ display, orientation, onTap, interactive, hideNames, selected, frets: only }: Props) {
  const { state } = useWorkbench();
  const tuning = getTuning(state.instrument, state.tuning);
  const instrument = INSTRUMENT_BY_ID.get(state.instrument)!;
  const capo = tuning.capo ?? 0;
  const frets = only ?? Math.min(state.frets, instrument.maxFrets - capo);
  const chosen = selected ?? state.tapped;
  const nStrings = tuning.strings.length;
  const vertical = orientation === 'vertical';

  const wrapRef = useRef<HTMLElement>(null);
  const [avail, setAvail] = useState<number | null>(null);
  useEffect(() => {
    const el = wrapRef.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAvail(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const layout = useMemo(() => layoutFor(frets, vertical ? null : avail), [frets, vertical, avail]);

  // A mirrored neck has its nut on the right, so start the scroller at that end (and back at the left when unmirrored).
  useLayoutEffect(() => {
    const scroller = wrapRef.current?.parentElement;
    if (!scroller || vertical) return;
    scroller.scrollLeft = state.leftHanded ? scroller.scrollWidth : 0;
  }, [state.leftHanded, vertical, frets, avail]);

  const stringGap = vertical ? 46 : 38;
  const margin = vertical ? 26 : 22;
  const across = margin * 2 + stringGap * (nStrings - 1);
  const W = vertical ? across + 28 : layout.length + G + 16;
  const H = vertical ? layout.length + G + 16 : across + 22;

  // In horizontal view the highest-pitched string sits on top (tab convention);
  // in vertical view the lowest string is on the left (chord-chart convention).
  const strPos = (s: number) => (vertical ? 28 + margin + s * stringGap : margin + (nStrings - 1 - s) * stringGap);
  const fretCenter = (f: number) => (f === 0 ? OPEN_ZONE / 2 : (layout.xs[f - 1] + layout.xs[f]) / 2);
  const cellLen = (f: number) => (f === 0 ? OPEN_ZONE : layout.xs[f] - layout.xs[f - 1]);
  const fretLine = (f: number) => (f === 0 ? 0 : layout.xs[f - 1]);
  const pt = (s: number, along: number) => (vertical ? { x: strPos(s), y: along + G } : { x: along + G, y: strPos(s) });

  const markByKey = new Map(display.marks.map((m) => [`${m.string}:${m.fret}`, m]));
  const range = display.range;
  const stringName = (s: number) => noteLabel(noteFromPc(mod12(tuning.strings[s]), state.accidentals));
  const label = (m: Mark) => (state.labels === 'intervals' && m.interval ? typesetInterval(m.interval) : m.label);

  // Roving focus for the interactive grid: one tab stop, arrows move.
  const [focusAt, setFocus] = useState<[number, number]>([0, 0]);
  // Fewer strings or frets than before must not leave the neck without a tab stop.
  const focus: [number, number] = [Math.min(focusAt[0], nStrings - 1), Math.min(focusAt[1], frets)];
  const cellRefs = useRef(new Map<string, SVGRectElement>());
  const move = (e: KeyboardEvent, s: number, f: number) => {
    // Mirrored for a left-handed neck, so the arrows still move the way the picture does.
    const [right, left] = state.leftHanded ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft'];
    const towardHigh = vertical ? right : 'ArrowUp';
    const towardLow = vertical ? left : 'ArrowDown';
    const up = vertical ? 'ArrowDown' : right;
    const down = vertical ? 'ArrowUp' : left;
    let ns = s;
    let nf = f;
    if (e.key === towardHigh) ns = Math.min(nStrings - 1, s + 1);
    else if (e.key === towardLow) ns = Math.max(0, s - 1);
    else if (e.key === up) nf = Math.min(frets, f + 1);
    else if (e.key === down) nf = Math.max(0, f - 1);
    else if (e.key === 'Home') nf = 0;
    else if (e.key === 'End') nf = frets;
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onTap?.(s, f);
      return;
    } else return;
    e.preventDefault();
    setFocus([ns, nf]);
    cellRefs.current.get(`${ns}:${nf}`)?.focus();
  };

  const barre = display.voicing?.barre;
  // The neck is drawn from the capo up, and its marker dots stay where the wood has them.
  const inlays = instrument.inlays.map((f) => f - capo).filter((f) => f > 0 && f <= frets);
  const fretless = instrument.family === 'bowed';
  const midAcross = (strPos(0) + strPos(nStrings - 1)) / 2;

  return (
    <figure ref={wrapRef} className={`neck neck--${orientation}${state.leftHanded ? ' neck--lefty' : ''}`}>
      {vertical && (
        <div className="neck__names" aria-hidden style={{ width: '100%', maxWidth: W }}>
          {tuning.strings.map((_, s) => (
            <span key={s} className={display.muted.includes(s) ? 'neck__name neck__name--muted' : 'neck__name'} style={{ left: `${(strPos(s) / W) * 100}%` }}>
              {display.muted.includes(s) ? '×' : stringName(s)}
            </span>
          ))}
        </div>
      )}
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width={W}
        height={H}
        className="neck__svg"
        {...(interactive
          ? { role: 'grid', 'aria-label': `${instrument.name} ${fretless ? 'fingerboard' : 'neck'}. Arrow keys move between strings and ${fretless ? 'semitone positions' : 'frets'}; Enter or Space toggles a note.`, 'aria-rowcount': nStrings }
          : { role: 'img', 'aria-label': `${instrument.name} ${fretless ? 'fingerboard' : 'fretboard'} showing ${display.focusText}` })}
      >
        {range && (
          <rect
            className="neck__range"
            {...(vertical
              ? { x: strPos(0) - 18, width: stringGap * (nStrings - 1) + 36, y: fretLine(range[0]) + G, height: layout.xs[Math.min(range[1], frets)] - fretLine(range[0]) }
              : { y: strPos(nStrings - 1) - 16, height: stringGap * (nStrings - 1) + 32, x: fretLine(range[0]) + G, width: layout.xs[Math.min(range[1], frets)] - fretLine(range[0]) })}
          />
        )}

        {/* inlay markers and their numbers */}
        <g aria-hidden>
          {inlays.map((f) => {
            const c = fretCenter(f) + G;
            const dbl = (f + capo) % 12 === 0;
            const offs = dbl ? [-stringGap, stringGap] : [0];
            return (
              <g key={f}>
                {offs.map((o) =>
                  vertical ? (
                    <circle key={o} cx={midAcross + o} cy={c} r={4} className="neck__inlay" />
                  ) : (
                    <circle key={o} cx={c} cy={midAcross + o} r={4} className="neck__inlay" />
                  ),
                )}
                {vertical ? (
                  <text x={strPos(0) - 24} y={c + 4} textAnchor="end" className="neck__fretnum">{f}</text>
                ) : (
                  <text x={c} y={strPos(0) + 26} textAnchor="middle" className="neck__fretnum">{f}</text>
                )}
              </g>
            );
          })}
        </g>

        {layout.xs.map((x, i) => {
          const a = strPos(0);
          const b = strPos(nStrings - 1);
          const p = x + G;
          // A bowed instrument has no frets: these are only guides to where each semitone falls.
          const cls = i === 0 ? (capo ? 'neck__nut neck__nut--capo' : 'neck__nut') : fretless ? 'neck__fret--guide' : 'neck__fret';
          return vertical ? (
            <line key={i} x1={a} x2={b} y1={p} y2={p} className={cls} />
          ) : (
            <line key={i} y1={a} y2={b} x1={p} x2={p} className={cls} />
          );
        })}

        {/* Beginner tapes across the fingerboard, numbered with the finger that stops there. */}
        {fretless &&
          (instrument.tapes ?? [])
            .filter((t) => t.fret <= frets)
            .map((t) => {
              const c = fretCenter(t.fret) + G;
              const a = strPos(0) + (vertical ? -10 : 10);
              const b = strPos(nStrings - 1) + (vertical ? 10 : -10);
              return (
                <g key={`tape${t.fret}`} aria-hidden>
                  {vertical ? <line x1={a} x2={b} y1={c} y2={c} className="neck__tape" /> : <line y1={a} y2={b} x1={c} x2={c} className="neck__tape" />}
                  {vertical ? (
                    <text x={strPos(0) - 24} y={c + 4} textAnchor="end" className="neck__tapenum">{t.finger}</text>
                  ) : (
                    <text x={c} y={strPos(0) + 26} textAnchor="middle" className="neck__tapenum">{t.finger}</text>
                  )}
                </g>
              );
            })}

        {tuning.strings.map((_, s) => {
          const weight = 0.7 + (1 - s / Math.max(1, nStrings - 1)) * 1.3;
          const p = strPos(s);
          return vertical ? (
            <line key={s} x1={p} x2={p} y1={G} y2={layout.length + G} strokeWidth={weight} className="neck__string" />
          ) : (
            <line key={s} y1={p} y2={p} x1={G} x2={layout.length + G} strokeWidth={weight} className="neck__string" />
          );
        })}

        {!vertical &&
          tuning.strings.map((_, s) => {
            const muted = display.muted.includes(s);
            return (
              <text key={`n${s}`} x={6} y={strPos(s) + 4} className={muted ? 'neck__muted' : 'neck__strname'} aria-hidden>
                {muted ? '×' : typesetSvg(stringName(s))}
              </text>
            );
          })}

        {barre && (
          <rect
            className="neck__barre"
            aria-hidden
            {...(() => {
              const c = fretCenter(barre.fret) + G;
              const a = strPos(barre.from);
              const b = strPos(barre.to);
              const lo = Math.min(a, b);
              const hi = Math.max(a, b);
              return vertical
                ? { x: lo - 9, width: hi - lo + 18, y: c - 9, height: 18, rx: 9 }
                : { y: lo - 9, height: hi - lo + 18, x: c - 9, width: 18, rx: 9 };
            })()}
          />
        )}

        {display.marks.map((m) => {
          const c = pt(m.string, fretCenter(m.fret));
          const text = label(m);
          return (
            <g key={`${m.string}:${m.fret}:${m.role}`} className={`head head--${m.role}`} transform={`translate(${c.x} ${c.y})`} pointerEvents="none" aria-hidden>
              {m.role === 'root' && <ellipse rx={18.5} ry={14.5} transform="rotate(-18)" className="head__ring" />}
              <ellipse rx={15} ry={11.5} transform="rotate(-18)" className="head__shape" />
              <text y={4} textAnchor="middle" className="head__label" style={{ fontSize: text.length > 2 ? 10 : 12 }}>
                {typesetSvg(text)}
              </text>
              {m.finger ? (
                <text x={vertical ? 19 : 15} y={vertical ? -11 : -13} className="head__finger">{m.finger}</text>
              ) : null}
            </g>
          );
        })}

        {interactive &&
          tuning.strings.map((_, s) => (
            <g key={`r${s}`} role="row" aria-rowindex={s + 1}>
              {Array.from({ length: frets + 1 }, (_, f) => {
                const c = pt(s, fretCenter(f));
                const key = `${s}:${f}`;
                const name = noteLabel(noteFromPc(mod12(tuning.strings[s] + f), state.accidentals));
                const on = chosen.includes(key);
                return (
                  <rect
                    key={key}
                    ref={(el) => {
                      if (el) cellRefs.current.set(key, el);
                      else cellRefs.current.delete(key);
                    }}
                    x={vertical ? c.x - stringGap / 2 : c.x - cellLen(f) / 2}
                    y={vertical ? c.y - cellLen(f) / 2 : c.y - stringGap / 2}
                    width={vertical ? stringGap : cellLen(f)}
                    height={vertical ? cellLen(f) : stringGap}
                    className="neck__hit"
                    role="gridcell"
                    aria-selected={on}
                    aria-label={`${stringName(s)} string, ${f === 0 ? 'open' : fretless ? `${f} semitone${f > 1 ? 's' : ''} up` : `fret ${f}`}${hideNames ? '' : `: ${name}`}`}
                    tabIndex={focus[0] === s && focus[1] === f ? 0 : -1}
                    onFocus={() => setFocus([s, f])}
                    onClick={() => onTap?.(s, f)}
                    onKeyDown={(e) => move(e, s, f)}
                  />
                );
              })}
            </g>
          ))}
      </svg>
    </figure>
  );
}

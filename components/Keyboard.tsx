'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { KeyMark } from '@/lib/display';
import { typesetInterval } from '@/lib/display';
import { keyboardLayout } from '@/lib/theory/piano';
import { mod12, noteFromPc, noteLabel, type AccidentalPreference } from '@/lib/theory/notes';
import { typesetSvg } from './Typeset';

interface Props {
  lo: number;
  hi: number;
  marks?: KeyMark[];
  /** Keys lit right now (sounding in playback or held by the player), with an optional colour each. */
  lit?: Map<number, string | true>;
  labels?: 'notes' | 'intervals';
  accidentals: AccidentalPreference;
  onPress?: (midi: number) => void;
  onRelease?: (midi: number) => void;
  /** Width of one white key; by default the keyboard fills its container down to 22px a key. */
  keyWidth?: number;
  height?: number;
  label?: string;
  /** Name every C (C3, C4…) on the keys, so the player can find middle C. */
  octaveNames?: boolean;
  /** Computer keys that play each note, printed on the keys (musical typing). */
  keyCaps?: Map<number, string>;
  /** A game asks for the notes, so the keys do not say them. */
  hideNames?: boolean;
}

const MIN_KEY = 22;

/**
 * A piano keyboard in the same engraved style as the neck: chord tones and scale degrees sit on
 * the keys as note-heads, and keys being played light up. Press with mouse, touch (slide across
 * for a glissando) or the arrow keys and Enter.
 */
export function Keyboard({ lo, hi, marks = [], lit, labels = 'notes', accidentals, onPress, onRelease, keyWidth, height = 150, label = 'Piano keyboard', octaveNames = true, keyCaps, hideNames }: Props) {
  const keys = useMemo(() => keyboardLayout(lo, hi), [lo, hi]);
  const whites = keys.filter((k) => !k.black).length;
  const wrapRef = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState<number | null>(null);
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAvail(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const w = keyWidth ?? Math.max(MIN_KEY, Math.min(46, avail ? avail / whites : 30));
  const W = whites * w;
  const bw = w * 0.62;
  const bh = height * 0.62;
  const markBy = new Map(marks.map((m) => [m.midi, m]));
  const interactive = !!onPress;

  // Pointer: press on down, release on up or when sliding to another key.
  const down = useRef<{ id: number; midi: number } | null>(null);
  const press = (midi: number) => onPress?.(midi);
  const release = (midi: number) => onRelease?.(midi);
  const onDown = (e: PointerEvent, midi: number) => {
    if (!interactive) return;
    e.preventDefault();
    (e.currentTarget as Element).releasePointerCapture?.(e.pointerId);
    down.current = { id: e.pointerId, midi };
    press(midi);
  };
  const onEnter = (e: PointerEvent, midi: number) => {
    const d = down.current;
    if (!d || d.id !== e.pointerId || d.midi === midi) return;
    release(d.midi);
    down.current = { id: e.pointerId, midi };
    press(midi);
  };
  const onUp = () => {
    const d = down.current;
    if (!d) return;
    down.current = null;
    release(d.midi);
  };
  useEffect(() => {
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  });

  // Keyboard: one tab stop, arrows move a key, Enter or Space plays it.
  const [focus, setFocus] = useState(() => Math.min(hi, Math.max(lo, 60)));
  const refs = useRef(new Map<number, SVGRectElement>());
  const held = useRef<number | null>(null);
  const onKey = (e: KeyboardEvent, midi: number) => {
    let next = midi;
    if (e.key === 'ArrowRight') next = Math.min(hi, midi + 1);
    else if (e.key === 'ArrowLeft') next = Math.max(lo, midi - 1);
    else if (e.key === 'ArrowUp') next = Math.min(hi, midi + 12);
    else if (e.key === 'ArrowDown') next = Math.max(lo, midi - 12);
    else if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
      e.preventDefault();
      held.current = midi;
      press(midi);
      return;
    } else return;
    e.preventDefault();
    setFocus(next);
    refs.current.get(next)?.focus();
  };
  const onKeyUp = (e: KeyboardEvent) => {
    if ((e.key === 'Enter' || e.key === ' ') && held.current !== null) {
      release(held.current);
      held.current = null;
    }
  };

  // Middle of the keyboard in view on first layout, when it scrolls.
  useEffect(() => {
    const el = wrapRef.current;
    if (el && el.scrollWidth > el.clientWidth) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
  }, [W]);

  const name = (m: number) => noteLabel(noteFromPc(mod12(m), accidentals));
  const head = (m: KeyMark, cx: number, cy: number, small: boolean) => {
    const text = labels === 'intervals' && m.interval ? typesetInterval(m.interval) : m.label;
    const rx = small ? Math.min(11, bw * 0.46) : Math.min(13, w * 0.42);
    return (
      <g className={`head head--${m.role}`} transform={`translate(${cx} ${cy})`} pointerEvents="none" aria-hidden>
        {m.role === 'root' && <ellipse rx={rx + 3} ry={rx * 0.78 + 3} transform="rotate(-18)" className="head__ring" />}
        <ellipse rx={rx} ry={rx * 0.78} transform="rotate(-18)" className="head__shape" />
        <text y={3.5} textAnchor="middle" className="head__label" style={{ fontSize: text.length > 2 ? 8.5 : 10.5 }}>
          {typesetSvg(text)}
        </text>
      </g>
    );
  };
  const litClass = (m: number) => (lit?.has(m) ? ' key--lit' : '');
  const litStyle = (m: number) => {
    const c = lit?.get(m);
    return typeof c === 'string' ? ({ '--lit': c } as React.CSSProperties) : undefined;
  };
  const keyProps = (midi: number) =>
    interactive
      ? {
          role: 'button' as const,
          tabIndex: focus === midi ? 0 : -1,
          'aria-label': hideNames ? `Key ${midi - lo + 1} of ${hi - lo + 1}, ${[1, 3, 6, 8, 10].includes(mod12(midi)) ? 'black' : 'white'}` : `${name(midi)}${Math.floor(midi / 12) - 1}${markBy.has(midi) ? `, ${markBy.get(midi)!.role === 'root' ? 'root' : 'marked'}` : ''}`,
          'aria-pressed': lit?.has(midi) ?? false,
          ref: (el: SVGRectElement | null) => {
            if (el) refs.current.set(midi, el);
            else refs.current.delete(midi);
          },
          onPointerDown: (e: PointerEvent) => onDown(e, midi),
          onPointerEnter: (e: PointerEvent) => onEnter(e, midi),
          onKeyDown: (e: KeyboardEvent) => onKey(e, midi),
          onKeyUp,
          onFocus: () => setFocus(midi),
        }
      : {};

  return (
    <div ref={wrapRef} className="keys-wrap">
      <svg
        viewBox={`0 0 ${W} ${height + 2}`}
        width={W}
        height={height + 2}
        className="keys"
        {...(interactive ? { role: 'group', 'aria-label': `${label}. Arrow keys move, Enter or Space plays.` } : { role: 'img', 'aria-label': `${label}${marks.length ? `: ${[...new Set(marks.map((m) => m.label))].join(', ')}` : ''}` })}
      >
        {keys
          .filter((k) => !k.black)
          .map((k) => {
            const x = k.x * w;
            const m = markBy.get(k.midi);
            return (
              <g key={k.midi}>
                <rect x={x + 0.5} y={0.5} width={Math.max(0, w - 1)} height={height} rx={3} className={`key key--white${litClass(k.midi)}`} style={litStyle(k.midi)} {...keyProps(k.midi)} />
                {octaveNames && mod12(k.midi) === 0 && (
                  <text x={x + w / 2} y={height - 7} textAnchor="middle" className={k.midi === 60 ? 'key__c key__c--middle' : 'key__c'} aria-hidden>
                    C{Math.floor(k.midi / 12) - 1}
                  </text>
                )}
                {m && head(m, x + w / 2, height - (octaveNames ? 30 : 20), false)}
                {keyCaps?.has(k.midi) && (
                  <text x={x + w / 2} y={height - (octaveNames && mod12(k.midi) === 0 ? 22 : 9)} textAnchor="middle" className="key__cap" aria-hidden>
                    {keyCaps.get(k.midi)}
                  </text>
                )}
              </g>
            );
          })}
        {keys
          .filter((k) => k.black)
          .map((k) => {
            const x = k.x * w + w * 0.3 - bw / 2;
            const m = markBy.get(k.midi);
            return (
              <g key={k.midi}>
                <rect x={x} y={0.5} width={bw} height={bh} rx={2.5} className={`key key--black${litClass(k.midi)}`} style={litStyle(k.midi)} {...keyProps(k.midi)} />
                {m && head(m, x + bw / 2, bh - 16, true)}
                {keyCaps?.has(k.midi) && (
                  <text x={x + bw / 2} y={bh - 7} textAnchor="middle" className="key__cap key__cap--black" aria-hidden>
                    {keyCaps.get(k.midi)}
                  </text>
                )}
              </g>
            );
          })}
      </svg>
    </div>
  );
}

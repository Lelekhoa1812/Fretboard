'use client';

import { useRef, type KeyboardEvent } from 'react';
import { CIRCLE, parentPlace, placeOf, signature, signatureText, type Ring } from '@/lib/theory/circle';
import { mod12, noteFromPc, noteLabel } from '@/lib/theory/notes';
import { strum } from '@/lib/audio/synth';
import { typesetSvg } from '../Typeset';
import { useWorkbench } from '../state';

const SIZE = 320;
const C = SIZE / 2;
const R = { major: [104, 156], minor: [62, 104] } as const;

const polar = (r: number, deg: number) => [C + r * Math.sin((deg * Math.PI) / 180), C - r * Math.cos((deg * Math.PI) / 180)];
function wedge(index: number, [r0, r1]: readonly [number, number]) {
  const a = index * 30 - 15;
  const b = a + 30;
  const [x1, y1] = polar(r1, a);
  const [x2, y2] = polar(r1, b);
  const [x3, y3] = polar(r0, b);
  const [x4, y4] = polar(r0, a);
  return `M${x1} ${y1}A${r1} ${r1} 0 0 1 ${x2} ${y2}L${x3} ${y3}A${r0} ${r0} 0 0 0 ${x4} ${y4}Z`;
}

/**
 * Twelve major keys a fifth apart with their relative minors inside. The six keys whose chords
 * belong to the current key are tinted: they are always the key's own place and its neighbours.
 */
export function CircleOfFifths() {
  const { state, dispatch } = useWorkbench();
  const refs = useRef(new Map<string, SVGPathElement>());
  const here = placeOf(state.rootPc, state.keyScale);
  const parent = parentPlace(state.rootPc, state.keyScale);
  // Keys are written with the fewest accidentals: E♭ rather than D♯, whichever the player prefers elsewhere.
  const name = (pc: number, i: number) => noteLabel(noteFromPc(pc, signature(i, state.accidentals).kind === 'sharp' || i === 0 ? 'sharps' : 'flats'));
  const say = (s: string) => s.replace('♭', ' flat').replace('♯', ' sharp');

  const pick = (index: number, ring: Ring) => {
    const pc = CIRCLE[mod12(index)][ring];
    dispatch({ type: 'set', patch: { rootPc: pc, keyScale: ring, caption: null, coachNotes: null } });
    strum([48 + pc, 48 + pc + (ring === 'major' ? 4 : 3), 55 + pc]);
  };
  const onKey = (e: KeyboardEvent, index: number, ring: Ring) => {
    let to: [number, Ring];
    if (e.key === 'ArrowRight') to = [mod12(index + 1), ring];
    else if (e.key === 'ArrowLeft') to = [mod12(index - 1), ring];
    else if (e.key === 'ArrowUp') to = [index, 'major'];
    else if (e.key === 'ArrowDown') to = [index, 'minor'];
    else if (e.key === 'Enter' || e.key === ' ') to = [index, ring];
    else return;
    e.preventDefault();
    pick(...to);
    refs.current.get(to.join(':'))?.focus();
  };

  const centre = parent ?? here.index;
  const sig = signature(centre, state.accidentals);
  const relRing: Ring = here.ring === 'major' ? 'minor' : 'major';
  const plain = state.keyScale === 'major' || state.keyScale === 'minor';
  return (
    <section className="circle" aria-labelledby="circle-h">
      <h2 id="circle-h" className="section-h">Circle of fifths</h2>
      <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="circle__svg" role="radiogroup" aria-label="Circle of fifths. Left and right move by a fifth, up and down between major and its relative minor.">
        {(['major', 'minor'] as const).flatMap((ring) =>
          CIRCLE.map((p, i) => {
            const on = here.index === i && here.ring === ring;
            const near = parent !== null && [mod12(parent - 1), parent, mod12(parent + 1)].includes(i);
            const [x, y] = polar((R[ring][0] + R[ring][1]) / 2, i * 30);
            const label = `${name(p[ring], i)}${ring === 'minor' ? 'm' : ''}`;
            return (
              <g key={`${ring}${i}`} className={`circle__key circle__key--${ring}${near ? ' circle__key--near' : ''}${on ? ' circle__key--on' : ''}`}>
                <path
                  ref={(el) => {
                    if (el) refs.current.set(`${i}:${ring}`, el);
                    else refs.current.delete(`${i}:${ring}`);
                  }}
                  d={wedge(i, R[ring])}
                  role="radio"
                  aria-checked={on}
                  aria-label={`${say(name(p[ring], i))} ${ring}${near && !on ? ', shares its chords' : ''}`}
                  tabIndex={on ? 0 : -1}
                  onClick={() => pick(i, ring)}
                  onKeyDown={(e) => onKey(e, i, ring)}
                />
                <text x={x} y={y} textAnchor="middle" dominantBaseline="central" aria-hidden>{typesetSvg(label)}</text>
              </g>
            );
          }),
        )}
        {parent !== null && (
          <text x={C} y={C} textAnchor="middle" className="circle__sig" aria-hidden>
            <tspan x={C} dy="-0.1em" className="circle__count">{sig.count || 'No'}</tspan>
            <tspan x={C} dy="1.4em">{sig.kind ? `${sig.kind}${sig.count === 1 ? '' : 's'}` : 'sharps or flats'}</tspan>
          </text>
        )}
      </svg>
      {plain && (
        <p className="circle__note">
          {signatureText(centre, state.accidentals).replace(/^n/, 'N')}. Relative {relRing}:{' '}
          <button className="link" onClick={() => pick(here.index, relRing)}>
            {name(CIRCLE[here.index][relRing], here.index)} {relRing}
          </button>
          . Closest keys:{' '}
          {[1, -1].map((d, n) => (
            <span key={d}>
              {n > 0 && ' and '}
              <button className="link" onClick={() => pick(here.index + d, here.ring)}>
                {name(CIRCLE[mod12(here.index + d)][here.ring], mod12(here.index + d))} {here.ring}
              </button>
            </span>
          ))}
          .
        </p>
      )}
    </section>
  );
}

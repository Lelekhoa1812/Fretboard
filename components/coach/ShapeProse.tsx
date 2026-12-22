'use client';

import { useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { findShapes, type ShapeFinding } from '@/lib/coach/shapes';
import { identifyChord, parseChordSymbol } from '@/lib/theory/chords';
import { getTuning } from '@/lib/theory/instruments';
import { mod12, pc } from '@/lib/theory/notes';
import { findVoicings } from '@/lib/theory/voicings';
import { strum } from '@/lib/audio/synth';
import { typeset } from '../Typeset';
import { useShell } from '../shell';
import { useWorkbench } from '../state';

const MARK = '⟦shape:';
const PLUGINS = [[remarkGfm, { singleTilde: false }]] as [typeof remarkGfm, { singleTilde: boolean }][];

/**
 * Coach text with every chord shape turned into a chip: tap to see and hear
 * it on the fretboard. Each shape is checked by the theory engine against the
 * chord the text names, and a wrong one is flagged with what it really is.
 */
export function ShapeProse({ text, onSend, interactive }: { text: string; onSend: (t: string) => void; interactive: boolean }) {
  const { state } = useWorkbench();
  const tuning = getTuning(state.instrument, state.tuning);
  const { md, shapes } = useMemo(() => {
    // Shapes inside fenced code blocks stay as written.
    const fences = [...text.matchAll(/```[\s\S]*?(```|$)/g)].map((m) => [m.index!, m.index! + m[0].length]);
    const found = findShapes(text, tuning, state.accidentals).filter((f) => !fences.some(([a, b]) => f.start >= a && f.start < b));
    let out = '';
    let at = 0;
    found.forEach((f, i) => {
      out += text.slice(at, f.start) + `\`${MARK}${i}⟧\``;
      at = f.end;
    });
    return { md: out + text.slice(at), shapes: found };
  }, [text, tuning, state.accidentals]);

  return (
    <ReactMarkdown
      remarkPlugins={PLUGINS}
      disallowedElements={['img']}
      unwrapDisallowed
      components={{
        // Wider than a phone scrolls inside its own box, reachable by keyboard, and never widens the chat.
        table: ({ children }) => (
          <div className="prose__table" role="region" aria-label="Table" tabIndex={0}>
            <table>{children}</table>
          </div>
        ),
        code({ children, ...rest }) {
          const s = String(children);
          if (s.startsWith(MARK)) {
            const f = shapes[Number(s.slice(MARK.length, -1))];
            if (f) return <ShapeChip f={f} onSend={onSend} interactive={interactive} />;
          }
          return <code {...rest}>{children}</code>;
        },
      }}
    >
      {md}
    </ReactMarkdown>
  );
}

function ShapeChip({ f, onSend, interactive }: { f: ShapeFinding; onSend: (t: string) => void; interactive: boolean }) {
  const { state, dispatch } = useWorkbench();
  const { revealNeck } = useShell();
  const t = getTuning(state.instrument, state.tuning);
  const shape = f.frets.map((x) => (x === null ? 'x' : x)).join(' ');
  const show = () => {
    const midis = f.frets.flatMap((x, i) => (x === null ? [] : [t.strings[i] + x]));
    const name = (f.verdict === 'mismatch' ? undefined : f.claimed) ?? identifyChord(midis.map(mod12), { bassPc: mod12(Math.min(...midis)), pref: state.accidentals })[0]?.chord.symbol;
    const c = name ? parseChordSymbol(name.replace('♯', '#').replace('♭', 'b')) : null;
    const id = f.frets.map((x) => (x === null ? 'x' : x)).join('-');
    const known = c ? findVoicings(c, t, { limit: 400, maxFret: 24 }).some((v) => v.id === id) : false;
    if (c) dispatch({ type: 'set', patch: { view: 'chords', rootPc: pc(c.root), chordQuality: c.quality.id, voicingId: known ? id : null, range: null, caption: `${c.label}: ${shape}`, coachNotes: known ? null : midis.map(mod12) } });
    strum(midis);
    revealNeck();
  };
  const label = f.verdict === 'ok' ? `${f.claimed}, checked` : f.verdict === 'mismatch' ? `the app reads this as ${f.actual}, not ${f.claimed}` : `reads as ${f.actual}`;
  return (
    <span className={`shape shape--${f.verdict}`}>
      <button className="shape__chip" onClick={show} aria-label={`Show and play ${shape}: ${label}`} title={`Show and play on the fretboard (${label})`}>
        <span className="shape__frets">{shape}</span>
        {f.verdict === 'ok' && <span className="shape__mark" aria-hidden="true">✓</span>}
      </button>
      {f.verdict === 'mismatch' && (
        <span className="shape__warn">
          {typeset(`⚠ this shape is ${f.actual}, not ${f.claimed}`)}
          {interactive && (
            <button className="link" onClick={() => onSend(`You wrote ${f.claimed} as ${shape.replace(/ /g, '-')}, but the app reads that shape as ${f.actual}. What is the right shape for ${f.claimed}?`)}>
              Ask for the right shape
            </button>
          )}
        </span>
      )}
    </span>
  );
}

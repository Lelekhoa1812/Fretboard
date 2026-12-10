import { Fragment, type ReactNode } from 'react';

const ACC = /([♭♯𝄪𝄫♮])/u;

/**
 * Musical accidentals come from a music face whose metrics differ from the
 * text faces. Wrapping them lets CSS size and seat them on the baseline.
 */
export function Acc({ children }: { children: string }) {
  return <>{typeset(children)}</>;
}

export function typeset(text: string): ReactNode {
  if (!ACC.test(text)) return text;
  return text.split(ACC).map((part, i) =>
    ACC.test(part) ? (
      <span key={i} className="acc">
        {part}
      </span>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

/** SVG version: accidentals as tspans, slightly raised and enlarged. */
export function typesetSvg(text: string): ReactNode {
  if (!ACC.test(text)) return text;
  return text.split(ACC).map((part, i) =>
    ACC.test(part) ? (
      <tspan key={i} className="acc">
        {part}
      </tspan>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

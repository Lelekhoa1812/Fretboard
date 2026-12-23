import type { ReadNote } from '@/lib/practice/reading';

/** Where the staff's lines sit: the bottom one at y=80, ten apart. */
const y = (step: number) => 80 - step * 5;
const CLEF_NAME = { treble: 'treble', alto: 'alto', bass: 'bass' } as const;

/** One note on a five-line staff. Drawn, not typed: music symbols are missing from many fonts. */
export function Staff({ note }: { note: ReadNote }) {
  const ledgers: number[] = [];
  for (let s = -2; s >= note.step; s -= 2) ledgers.push(s);
  for (let s = 10; s <= note.step; s += 2) ledgers.push(s);
  const up = note.step < 4;
  return (
    <svg className="staff" viewBox="0 0 200 120" role="img" aria-label={`A note ${describe(note.step)}, ${CLEF_NAME[note.clef]} clef${note.acc ? (note.acc > 0 ? ', with a sharp' : ', with a flat') : ''}`}>
      {[0, 2, 4, 6, 8].map((s) => (
        <line key={s} className="staff__line" x1="8" x2="192" y1={y(s)} y2={y(s)} />
      ))}
      {note.clef === 'treble' && (
        <path className="staff__clef" d="M32 91c-1 6-11 6-11 0 0-4 6-5 7-1M32 91C34 82 24 40 27 30c2-9 10-13 10-4 0 12-20 22-20 37 0 11 10 17 19 15 10-2 11-18 0-19-11-1-14 12-5 17" />
      )}
      {note.clef === 'bass' && (
        <>
          <path className="staff__clef" d="M20 52c0-6 6-10 12-10 8 0 12 6 12 14 0 13-10 21-26 29" />
          <circle className="staff__dot" cx="22" cy="51" r="4" />
          <circle className="staff__dot" cx="50" cy="45" r="2.4" />
          <circle className="staff__dot" cx="50" cy="55" r="2.4" />
        </>
      )}
      {note.clef === 'alto' && (
        <>
          <rect className="staff__dot" x="16" y="40" width="5" height="40" />
          <line className="staff__line" x1="25" x2="25" y1="40" y2="80" />
          <path className="staff__clef" d="M26 60c5-2 7-5 8-9 2 7 14 5 14-3 0-9-12-11-14-4M26 60c5 2 7 5 8 9 2-7 14-5 14 3 0 9-12 11-14 4" />
        </>
      )}
      {ledgers.map((s) => (
        <line key={s} className="staff__line" x1="103" x2="129" y1={y(s)} y2={y(s)} />
      ))}
      {note.acc === 1 && <path className="staff__acc" d={`M94 ${y(note.step) - 11}v24M100 ${y(note.step) - 13}v24M90 ${y(note.step) - 2}l14-4M90 ${y(note.step) + 8}l14-4`} />}
      {note.acc === -1 && <path className="staff__acc" d={`M94 ${y(note.step) - 16}v21c5-2 10-6 8-10s-6-3-8 0`} />}
      <ellipse className="staff__head" cx="116" cy={y(note.step)} rx="6.6" ry="4.8" transform={`rotate(-20 116 ${y(note.step)})`} />
      <line className="staff__stem" x1={up ? 122 : 110} x2={up ? 122 : 110} y1={y(note.step)} y2={y(note.step) + (up ? -30 : 30)} />
    </svg>
  );
}

/** The note's place in words, for those who cannot see it. */
function describe(step: number): string {
  const nth = ['first', 'second', 'third', 'fourth', 'fifth'];
  if (step < 0) return step === -1 ? 'just below the staff' : `on or below ledger line ${Math.floor(-step / 2)} below the staff`;
  if (step > 8) return step === 9 ? 'just above the staff' : `on or above ledger line ${Math.floor((step - 8) / 2)} above the staff`;
  return step % 2 === 0 ? `on the ${nth[step / 2]} line` : `in the ${nth[(step - 1) / 2]} space`;
}

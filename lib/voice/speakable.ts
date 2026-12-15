/**
 * Turns the coach's written answer into text a speech engine reads well, and
 * splits it into short sentences so speaking can start before the answer ends.
 */
const ROMAN: Record<string, string> = { i: 'one', ii: 'two', iii: 'three', iv: 'four', v: 'five', vi: 'six', vii: 'seven' };

const ORD = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

/** "x 0 2 2 1 0" on E A D G B E becomes "low E string muted, A string open, D string 2nd fret, …". */
function byString(cells: string[], strings: string[]): string {
  const name = (i: number) => {
    const n = strings[i];
    const repeated = strings.indexOf(n) !== strings.lastIndexOf(n);
    if (!repeated) return `${n} string`;
    return `${i === strings.indexOf(n) ? 'low' : 'high'} ${n} string`;
  };
  return cells.map((c, i) => `${name(i)} ${/x/i.test(c) ? 'muted' : c === '0' ? 'open' : `${ORD(Number(c))} fret`}`).join(', ');
}

/**
 * @param strings Open-string names from the lowest, e.g. ["E","A","D","G","B","E"];
 * with them a fret pattern is read string by string.
 */
export function speakable(md: string, strings?: string[]): string {
  let t = md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s*/gm, '')
    .replace(/^\s*[-*•]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/\*\*|__|\*|_/g, '')
    .replace(/\|/g, ', ');
  // Fret patterns: "x32010", "x 3 2 0 1 0", "3-2-0-0-0-3" are read string by string.
  t = t.replace(/\b([x0-9](?:[ -]?[x0-9]){3,7})\b/gi, (m) => {
    const cells = m.includes(' ') || m.includes('-') ? m.split(/[ -]/) : m.split('');
    if (cells.length < 4 || cells.length > 8 || !cells.every((c) => /^(x|\d{1,2})$/i.test(c))) return m;
    if (/^\d{4}$/.test(m)) return m; // a year or a plain number, not frets
    if (strings && cells.length === strings.length) return byString(cells, strings);
    return 'frets ' + cells.map((c) => (/x/i.test(c) ? 'muted' : c)).join(', ');
  });
  // Roman-numeral progressions such as ii–V–I or IV-V.
  t = t.replace(/\b((?:[ivIV]{1,3}|vii|VII|vi|VI)(?:°|ø|7|maj7)?(?:\s*[–—-]\s*(?:[ivIV]{1,3}|vii|VII|vi|VI)(?:°|ø|7|maj7)?)+)\b/g, (m) =>
    m
      .split(/\s*[–—-]\s*/)
      .map((r) => {
        const base = r.replace(/°|ø|7|maj7/g, '');
        return (ROMAN[base.toLowerCase()] ?? r) + (r.includes('maj7') ? ' major seven' : r.endsWith('7') ? ' seven' : '');
      })
      .join(', '),
  );
  // The note A after a word that cannot be an article ("the A string", "open A", "your A minor") is said "ay", so a speech engine does not read it as the article "a".
  t = t.replace(/\b([Tt]he|[Oo]pen|[Yy]our|[Ll]ow|[Hh]igh|[Oo]n|[Oo]f|[Tt]o|[Aa]nd|[Oo]r|[Tt]hen|[Ff]rom|[Pp]lay|[Tt]une|[Tt]uning) A(?=\s+(?:string|strings|chord|minor|major|note|sharp|flat|seven|dominant|suspended|diminished|augmented|scale|pentatonic|blues)\b|[\s,.;:!?)]|$)/g, '$1 Ay');
  t = t
    .replace(/([A-G])\s?(?:♭|b)(?=$|[\s,.;:!?)/m0-9]|maj|dim|aug|sus|add)/g, '$1 flat')
    .replace(/([A-G])\s?(?:♯|#)/g, '$1 sharp')
    .replace(/°7/g, ' diminished seven')
    .replace(/°/g, ' diminished')
    .replace(/ø7?/g, ' half-diminished')
    .replace(/maj7\b/g, ' major seven')
    .replace(/(?<=[A-G](?: flat| sharp)?)dim\b/g, ' diminished')
    .replace(/(?<=[A-G](?: flat| sharp)?)aug\b/g, ' augmented')
    .replace(/sus([24])\b/g, ' suspended $1')
    .replace(/(?<=[A-G](?: flat| sharp)?)m7\b/g, ' minor seven')
    .replace(/(?<=[A-G](?: flat| sharp)?)7\b/g, ' seven')
    .replace(/(?<=[A-G](?: flat| sharp)?)m\b/g, ' minor')
    .replace(/→|->/g, ' to ')
    .replace(/\s+/g, ' ')
    .trim();
  return t;
}

/**
 * Splits on sentence ends; a long sentence is split again at a clause break so
 * no chunk is much over 160 characters. Returns complete chunks and the
 * unfinished remainder, so streaming text can be spoken as it arrives.
 */
export function takeSentences(text: string, final = false): { chunks: string[]; rest: string } {
  const chunks: string[] = [];
  const re = /[^.!?]+[.!?]+(?=\s|$)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length;
    if (!final && end === text.length) break; // the stream may still extend this sentence
    chunks.push(m[0].trim());
    last = end;
  }
  let rest = text.slice(last);
  if (final && rest.trim()) {
    chunks.push(rest.trim());
    rest = '';
  }
  const out: string[] = [];
  for (const c of chunks) {
    if (c.length <= 160) {
      out.push(c);
      continue;
    }
    let cur = '';
    for (const part of c.split(/(?<=[,;:—])\s+/)) {
      if ((cur + ' ' + part).trim().length > 160 && cur) {
        out.push(cur.trim());
        cur = part;
      } else cur = `${cur} ${part}`;
    }
    if (cur.trim()) out.push(cur.trim());
  }
  return { chunks: out.filter((c) => /[a-z0-9]/i.test(c)), rest };
}

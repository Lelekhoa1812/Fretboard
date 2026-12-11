/**
 * Checks on a found tab before the coach plays it: is it the song the user
 * asked for, who it is really by (tab sites mix up artist, title and
 * arranger), and what kind of part it is. A fingerstyle request deserves an
 * arrangement with a bass and a melody, not a lead line or strummed chords.
 */
import type { Tab } from '../music/tab';

const STOP = new Set(['the', 'and', 'of', 'a', 'an', 'in', 'tab', 'tabs', 'by', 'ft', 'feat', 'to', 'de', 'la', 'le']);

/** CJK, kana and hangul runs have no spaces: each run stands as one word. */
const CJK = /[぀-ヿ㐀-鿿가-힯豈-﫿]+/g;

/**
 * The words of a title or name, for matching: lower case, accents removed
 * ("Của" is "cua"), brackets dropped, numbers kept ("No. 1" is not "No. 3").
 */
export function titleWords(s: string, keepBrackets = false, keepStop = false): string[] {
  let t = s.toLowerCase().normalize('NFC');
  if (!keepBrackets) t = t.replace(/\([^)]*\)|\[[^\]]*\]|（[^）]*）/g, ' ');
  // Other scripts first, before accents come off: decomposing kana would split "で" in two.
  const cjk = t.match(CJK) ?? [];
  t = t.replace(CJK, ' ').normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  const latin = t
    // "Heaven's" is "heavens" and "Knockin'" is "knockin", as sites that drop apostrophes write them.
    .replace(/(\p{L})['’`](?=\p{L}|\s|$)/gu, '$1')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w && (keepStop || !STOP.has(w)) && (w.length > 1 || /\d/.test(w)));
  return [...latin, ...cjk];
}

/** Words that describe an arrangement or a recording, not another song. */
export const ARRANGEMENT = /^(fingerstyle|fingerpicking|fingerpicked|acoustic|guitar|guitars|classical|classic|solo|cover|version|ver|arr|arrangement|arranged|easy|simple|beginner|intro|full|complete|ost|theme|instrumental|standard|drop|tuning|capo|live|remastered|official|nylon|steel|transcribed|transcription|tutorial|lesson|tab|tabs|melody|chords?|piano|unplugged|original|soundtrack|from|movie|film|anime|op|ed|opening|ending|electric|clean|lead|rhythm|fingerpicked|cifra|[a-g]|\d{4})$/;

/** The parts of a tab-site title: "Film - Song | 原題 (Arranger cover)" has three. */
export function segments(s: string): string[] {
  return s
    .split(/\s[-–—|:/]\s|\s?[|｜/《》]\s?|\s-\s?|\s?-\s/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/**
 * Does a tab-site entry name this song? Every word of one of the titles it is
 * known by must be in one part of the entry, and that part may carry at most a
 * few other words (a film's name, "fingerstyle"); "Midnight Rain" is not
 * "The Rain", and "Song Two" is not "Song".
 */
export function namesSong(entry: { title: string; artist?: string }, titles: string[], extraOk: string[] = []): boolean {
  const ok = new Set(extraOk.flatMap((x) => titleWords(x)));
  const parts = [entry.title, ...segments(entry.title), entry.artist ?? '', ...segments(entry.artist ?? '')].filter(Boolean);
  return titles.some((t) => {
    // A one-word title keeps a leading article: "The Rain" is not "Rain" (but "Canon in D" is "Canon").
    const article = /^(the|a|an)\s/i.exec(t.trim())?.[1].toLowerCase();
    const keep = !!article && titleWords(t).length <= 1;
    const want = keep ? [article!, ...titleWords(t)] : titleWords(t);
    if (!want.length) return false;
    return parts.some((p) => {
      const have = titleWords(p, false, keep);
      if (!want.every((w) => have.includes(w))) return false;
      const extra = have.filter((w) => !want.includes(w) && !STOP.has(w) && !ARRANGEMENT.test(w) && !ok.has(w));
      return extra.length <= Math.floor(want.length / 2);
    });
  });
}

/** Players known for fingerstyle arrangements of other people's songs. */
const ARRANGER = /\b(sungha jung|kenneth acoustic|eddie van der meer|alip ba ta|igor presnyakov|peter gergely|albert gyorfi|kelly valleau|edward ong|ulli b(o|ö)gershausen|lonlonjp|redtabber|marcin|mattias krantz|fingerstyle)\b/i;

const GENERIC_ARTIST = /^(unknown|misc\.?|misc\.? soundtrack|soundtrack|various|various artists|traditional|fingerstyle( guitar)?|guitar|cover|covers|anonymous|n\/?a)$/i;

/** Who a tab is credited to, cleaned up: "Merry Go Round of Life" by "Howl's Moving Castle" is the other way round. */
export function creditOf(entry: { title: string; artist?: string }, titles: string[], givenArtist?: string): { title: string; artist: string; arranger?: string } {
  const rawTitle = entry.title.trim();
  let artist = (entry.artist ?? '').trim();
  const arrangerMatch = /\(([^()]*?)\s+(?:cover|arr\.?|arrangement|version)\b[^()]*\)/i.exec(rawTitle) ?? /\((?:arr\.?|arranged by)\s+([^()]+)\)/i.exec(rawTitle);
  let arranger = arrangerMatch?.[1]?.trim();
  // "(Guitar Cover)" names no one.
  if (arranger && titleWords(arranger).every((w) => ARRANGEMENT.test(w))) arranger = undefined;
  const clean = (s: string) => s.replace(/\s*\([^)]*\)|\s*\[[^\]]*\]/g, '').replace(/["“”]/g, '').replace(/\s+/g, ' ').trim();
  const isTitle = (s: string) => namesSong({ title: s }, titles);
  // "JVKE Guitar cover" is JVKE.
  const bare = (seg: string) => seg.replace(/(\s+(fingerstyle|guitar|acoustic|classical|cover|version|arrangement|tab|solo|ost))+\s*$/i, '').trim() || seg;
  // A quoted name in a long title ("\"Una Mattina\" Ludovico Einaudi guitar arrangement") is the song.
  const quoted = [...rawTitle.matchAll(/["“]([^"”]{2,60})["”]/g)].map((m) => m[1]).find(isTitle);
  const segs = quoted ? [quoted] : segments(clean(rawTitle));
  const titleSeg = segs.find(isTitle) ?? null;
  // The uploader put the song's name in the artist field.
  if (!titleSeg && isTitle(clean(artist))) {
    const other = bare(segs.find((s) => !isTitle(s)) ?? '');
    return { title: clean(artist), artist: givenArtist && other && !titleWords(other).some((w) => titleWords(givenArtist).includes(w)) ? givenArtist : other || givenArtist || '', ...(arranger ? { arranger } : {}) };
  }
  // An uploader or "Unknown" in the artist field: the real artist is usually the other part of the title.
  const otherSeg = segs.find((s) => s !== titleSeg && !ARRANGEMENT.test(titleWords(s).join(' ')));
  // The artist field holds an arranger when the title marks a cover or the name is a known arranger;
  // otherwise a film or album named beside the title is not the artist ("Spirited Away Ost - One Summer's Day").
  const arranged = ARRANGER.test(artist) || /\b(cover|arr\.?|arrangement|fingerstyle|guitar version)\b/i.test(rawTitle);
  // A known arranger in the artist field with nothing else to go on: they arranged it; the artist is the one asked about.
  if (ARRANGER.test(artist) && !otherSeg && !GENERIC_ARTIST.test(artist)) {
    if (!arranger) arranger = artist;
    artist = givenArtist && !titleWords(givenArtist).some((w) => titleWords(arranger!).includes(w)) ? givenArtist : '';
  } else if (GENERIC_ARTIST.test(artist) || (ARRANGER.test(artist) && otherSeg) || (arranged && givenArtist && otherSeg && titleWords(otherSeg).some((w) => titleWords(givenArtist).includes(w)) && !titleWords(artist).some((w) => titleWords(givenArtist).includes(w)))) {
    if (!GENERIC_ARTIST.test(artist) && !arranger) arranger = artist;
    artist = otherSeg ? bare(otherSeg) : givenArtist ?? (GENERIC_ARTIST.test(artist) ? '' : artist);
  }
  // "Always with Me Fingerstyle" is "Always with Me".
  const title = titleSeg && isTitle(bare(titleSeg)) ? bare(titleSeg) : titleSeg ?? clean(rawTitle);
  return { title, artist, ...(arranger && arranger !== artist ? { arranger } : {}) };
}

/** What kind of part a tab is, read from its notes. */
export type Texture = 'fingerstyle' | 'melody' | 'strummed' | 'sparse';

export interface TabCheck {
  texture: Texture;
  /** Bars that have notes in them. */
  bars: number;
  /** Share of bars with notes on both the bass strings and the treble strings. */
  bassAndMelody: number;
  /** Notes started per bar, on average. */
  density: number;
  maxFret: number;
  /** Fewer than twelve bars with notes: a riff or an intro, not the piece. */
  excerpt: boolean;
}

export function analyseTab(tab: Tab, strings = 6): TabCheck {
  const low = Math.max(1, Math.floor(strings / 2));
  const bars = new Map<number, { bass: boolean; treble: boolean; events: number }>();
  let chordy = 0;
  let sounding = 0;
  for (const e of tab.events) {
    if (!e.notes.length) continue;
    sounding++;
    if (e.notes.length >= 4) chordy++;
    const b = bars.get(e.bar) ?? { bass: false, treble: false, events: 0 };
    b.events++;
    for (const n of e.notes) {
      if (n.string < low) b.bass = true;
      else b.treble = true;
    }
    bars.set(e.bar, b);
  }
  const n = bars.size;
  const both = n ? [...bars.values()].filter((b) => b.bass && b.treble).length / n : 0;
  const density = n ? sounding / n : 0;
  const texture: Texture = !n || density < 1.5 ? 'sparse' : chordy / sounding >= 0.5 ? 'strummed' : both >= 0.5 ? 'fingerstyle' : 'melody';
  return { texture, bars: n, bassAndMelody: Math.round(both * 100) / 100, density: Math.round(density * 10) / 10, maxFret: tab.maxFret, excerpt: n < 12 };
}

/** How the check reads to a player. */
export const TEXTURE_LABEL: Record<Texture, string> = {
  fingerstyle: 'fingerstyle: bass and melody together',
  melody: 'a single melody or lead line',
  strummed: 'strummed chords',
  sparse: 'very few notes',
};

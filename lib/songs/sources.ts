import { keyOfChords, sameHarmony } from './harmony';

/**
 * How far to trust a chord or tab page, by the site it comes from. Sites where
 * players rate and correct each other's transcriptions, and licensed sheet
 * music, rank first; sites that guess chords from audio rank last; pages that
 * cannot hold a transcription (video, lyrics, social) are not used at all.
 */
export type Trust = 0 | 1 | 2 | 3;

const TIERS: Array<[Trust, string, RegExp]> = [
  [3, 'rated by players', /(^|\.)ultimate-guitar\.com$|(^|\.)songsterr\.com$/],
  [3, 'licensed sheet music', /(^|\.)musicnotes\.com$|(^|\.)sheetmusicplus\.com$|(^|\.)halleonard\.com$|(^|\.)praisecharts\.com$|(^|\.)worshiptogether\.com$/],
  [3, 'analysed by musicians', /(^|\.)hooktheory\.com$/],
  [2, 'edited chord site', /(^|\.)(e-chords|chordie|azchords|guitartabs\.cc|cifraclub|cifraclub\.com\.br|chords-and-tabs|tabs4acoustic|guitaretab|ukulele-tabs|ukutabs|ultimate-tabs|guitartabsexplorer|songsterr)\b/],
  [1, 'machine-detected chords', /(^|\.)(chordify\.net|chordu\.com|yalp\.ai|chordsworld|chordslounge|chords\.vip)/],
  [0, 'not a transcription', /(^|\.)(youtube\.com|youtu\.be|tiktok\.com|facebook\.com|instagram\.com|pinterest\.|reddit\.com|genius\.com|azlyrics\.com|lyrics\.|spotify\.com|apple\.com|amazon\.|wikipedia\.org|quora\.com)/],
];

export function siteTrust(url: string): { trust: Trust; why: string } {
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return { trust: 0, why: 'not a web page' };
  }
  for (const [trust, why, re] of TIERS) if (re.test(host)) return { trust, why };
  return { trust: 1, why: 'unrated site' };
}

/** Sites worth asking the search to look in first: the rated and edited ones. */
export const TRUSTED_SITES = ['ultimate-guitar.com', 'songsterr.com', 'e-chords.com', 'chordie.com', 'azchords.com', 'guitartabs.cc', 'cifraclub.com', 'tabs4acoustic.com', 'hooktheory.com'];

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/([a-z])['’`](?=[a-z]|\s|$)/g, '$1')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length > 1 && !['the', 'and', 'of', 'chords', 'tab', 'tabs', 'by', 'for', 'guitar'].includes(w));

/**
 * Whether a page is about this song: every word of the title is in the page's
 * title or address, and, when an artist is given, how much of it is there too.
 */
export function aboutSong(page: { title: string; url: string }, title: string, artist?: string): { song: boolean; artist: number } {
  const have = new Set([...norm(page.title), ...norm(decodeURIComponent(page.url).replace(/[-_/]/g, ' '))]);
  const want = norm(title);
  const by = artist ? norm(artist) : [];
  return { song: want.length > 0 && want.every((w) => have.has(w)), artist: by.length ? by.filter((w) => have.has(w)).length / by.length : 0 };
}

/** The artist a chord-site page names in its title ("Hallelujah Chords by Jeff Buckley"), if any. */
export function artistInTitle(pageTitle: string): string | null {
  const m = pageTitle.match(/(?:chords?|tabs?|ukulele|tab)\s+(?:by|-|–)\s+([^|@\-–(]+?)\s*(?:[|@\-–(]|$)/i);
  const a = m?.[1]?.trim();
  return a && a.length > 1 && a.length < 60 && !/ultimate|guitar|chords|songsterr|official|ver\b/i.test(a) ? a : null;
}

export interface RankedSheet<T> {
  item: T;
  score: number;
  trust: Trust;
  agree: number;
}

/**
 * Picks the sheet to teach from: trusted sites first, then the one most other
 * sources agree with, then the fullest. A lone sheet from an unrated site is
 * never preferred over a rated one that says something different.
 */
const SIMPLIFIED = /\b(easy|easier|simplified|simple|beginners?|no[- ]capo|no[- ]barre|3[- ]chords?)\b/i;

export function rankSheets<T extends { url: string; title: string; chords: string[]; sections: number; rating?: { stars: number; votes: number } }>(items: T[], title: string, artist?: string): RankedSheet<T>[] {
  // Agreement allows for a capo or another key (the same shapes moved) and for added sevenths:
  // "G D Em C" with capo 2 and "A E F#m D" without are one transcription.
  const agreeing = (i: number) => items.filter((x, j) => j !== i && sameHarmony(items[i].chords, x.chords).agree).length;
  return items
    .map((item, i) => {
      const { trust } = siteTrust(item.url);
      const about = aboutSong(item, title, artist);
      const agree = agreeing(i);
      // A simplified sheet ("easy version", "no capo", "beginner") is a step away from the recording,
      // and the app makes its own easier levels, so it ranks below a sheet of the chords as played.
      const simplified = SIMPLIFIED.test(`${item.title} ${item.url}`) ? 3 : 0;
      // Chords that sit in no one key are often a misread page (a chord diagram list, a menu), not the song.
      const fit = keyOfChords(item.chords)?.fit ?? 1;
      const misread = item.chords.length >= 4 && fit < 0.5 ? 2 : 0;
      // Players' ratings: a version many rated highly beats one few rated, or one rated poorly.
      const r = item.rating;
      const rated = r && r.votes >= 20 ? (r.stars >= 4.5 ? 1 + Math.min(1.5, Math.log10(r.votes) * 0.4) : r.stars < 3.8 ? -1.5 : 0) : 0;
      const score = trust * 2 + agree * 1.5 + Math.min(item.sections, 8) * 0.25 + (about.song ? 1 : -4) + about.artist * 1.5 - simplified - misread + rated;
      return { item, score, trust, agree };
    })
    .sort((a, b) => b.score - a.score);
}

/** How sure the coach can be of the chords it is about to teach. */
export function confidenceOf(best: { trust: Trust; agree: number }): 'high' | 'medium' | 'low' {
  if (best.trust >= 2 && best.agree >= 1) return 'high';
  if (best.trust >= 3 || best.agree >= 1) return 'medium';
  return 'low';
}

import { PIECES, pieceOn } from './pieces';
import { isScore, type Score } from './score';

/**
 * Where a learner left off, so a returning visit can pick up there: the main area they were in,
 * and the piece open in Learn a piece. Only the piece's title is kept: a starter piece is
 * rebuilt for the instrument in use now (so a change of instrument gives that instrument's
 * arrangement), and any other piece is found again among the learner's kept pieces.
 */
export const MAIN_KEY = 'fretboard.main';
export const OPEN_KEY = 'fretboard.playground.open';
const MINE_KEY = 'fretboard.playground.mine';

export type Main = 'explore' | 'playground';

export function readMain(): Main | null {
  try {
    const m = localStorage.getItem(MAIN_KEY);
    return m === 'explore' || m === 'playground' ? m : null;
  } catch {
    return null;
  }
}

export function keepMain(m: Main) {
  try {
    localStorage.setItem(MAIN_KEY, m);
  } catch {
    /* not kept */
  }
}

/** Remembers the piece now open in Learn a piece, or that none is. */
export function keepOpen(title: string | null) {
  try {
    if (title) localStorage.setItem(OPEN_KEY, title);
    else localStorage.removeItem(OPEN_KEY);
  } catch {
    /* not kept */
  }
}

/** The starter piece a title belongs to, under any of the names an instrument shows it by. */
export function starterByTitle(title: string) {
  return PIECES.find((p) => p.title === title || p.oneHand === title || p.line?.title === title);
}

/** The piece left open last time, as it should open on this instrument, or null if it cannot be found. */
export function openedPiece(instrument: string, stored: string | null = readOpen()): Score | null {
  if (!stored) return null;
  const starter = starterByTitle(stored);
  if (starter) return pieceOn(starter, instrument).score;
  try {
    const mine = JSON.parse(localStorage.getItem(MINE_KEY) ?? '[]');
    const hit = Array.isArray(mine) ? mine.find((m) => m && isScore(m.score) && m.score.title === stored) : null;
    return hit ? hit.score : null;
  } catch {
    return null;
  }
}

function readOpen(): string | null {
  try {
    return localStorage.getItem(OPEN_KEY);
  } catch {
    return null;
  }
}

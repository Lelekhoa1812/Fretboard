import { beforeEach, describe, expect, it } from 'vitest';
import { keepMain, keepOpen, openedPiece, readMain, starterByTitle } from '@/lib/playground/resume';
import { PIECES, pieceOn } from '@/lib/playground/pieces';

// A plain in-memory localStorage for the node test environment.
beforeEach(() => {
  const m = new Map<string, string>();
  (globalThis as { localStorage?: Storage }).localStorage = {
    getItem: (k: string) => (m.has(k) ? m.get(k)! : null),
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    length: 0,
  } as Storage;
});

describe('where a learner left off', () => {
  it('keeps the main area, and ignores anything else stored there', () => {
    expect(readMain()).toBeNull();
    keepMain('playground');
    expect(readMain()).toBe('playground');
    localStorage.setItem('fretboard.main', 'settings');
    expect(readMain()).toBeNull();
  });

  it('finds a starter piece by any title an instrument shows it under', () => {
    for (const p of PIECES) {
      for (const inst of ['guitar', 'piano', 'violin', 'bass4']) expect(starterByTitle(pieceOn(p, inst).title)?.id).toBe(p.id);
    }
  });

  it('reopens a starter piece as the instrument in use now plays it', () => {
    const ode = PIECES.find((p) => p.id === 'ode-to-joy')!;
    keepOpen(pieceOn(ode, 'piano').title);
    expect(openedPiece('piano')?.title).toBe(pieceOn(ode, 'piano').title);
    // Kept on piano, the guitar gets its own version of the same piece.
    expect(openedPiece('guitar')?.title).toBe(pieceOn(ode, 'guitar').title);
  });

  it('reopens a kept piece by title, and nothing when it is gone', () => {
    const score = { ...PIECES[0].score, title: 'My own tune' };
    localStorage.setItem('fretboard.playground.mine', JSON.stringify([{ score, added: 1 }]));
    keepOpen('My own tune');
    expect(openedPiece('guitar')?.title).toBe('My own tune');
    keepOpen('A piece no longer kept');
    expect(openedPiece('guitar')).toBeNull();
    keepOpen(null);
    expect(openedPiece('guitar')).toBeNull();
  });
});

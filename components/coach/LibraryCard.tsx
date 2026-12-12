'use client';

import { useState } from 'react';
import { INSTRUMENT_BY_ID } from '@/lib/theory/instruments';
import { loadLibraryScores, shortLicence } from '@/lib/playground/library-client';
import { openInPlayground } from '@/lib/playground/score';
import { useWorkbench } from '../state';

export interface LibraryHit {
  id: number;
  title: string;
  composer: string;
  opus?: string;
  writtenFor: string;
  licence: string;
  movements: boolean;
}

/**
 * Pieces the coach found in the public-domain library. Learn it loads the piece (every movement)
 * and opens it in the Playground's Learn a piece, on the instrument the user has now.
 */
export function LibraryCard({ pieces, widened }: { pieces: LibraryHit[]; widened?: boolean }) {
  const { state } = useWorkbench();
  const inst = INSTRUMENT_BY_ID.get(state.instrument as never);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<{ id: number; text: string } | null>(null);

  const learn = async (id: number, writtenFor: string) => {
    setBusy(id);
    setError(null);
    try {
      const got = await loadLibraryScores(id, writtenFor);
      openInPlayground(got.original, state.instrument, got.movements);
    } catch (e) {
      setError({ id, text: (e as Error).message || 'That piece could not be loaded.' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="card libcard" aria-label="Pieces from the public-domain library">
      <div>
        <h3 className="part__title">From the public-domain library</h3>
        <p className="part__by">
          {widened ? `Written for other instruments; the Playground plays the tune on ${inst?.name.toLowerCase() ?? 'your instrument'}` : `Opens in the Playground, arranged for ${inst?.name.toLowerCase() ?? 'your instrument'}`}
        </p>
      </div>
      <ul className="libcard__list">
        {pieces.map((p) => (
          <li key={p.id} className="libcard__row">
            <div className="libcard__what">
              <span className="libcard__title">{p.title}</span>
              <span className="libcard__meta">
                {p.composer}
                {p.opus ? `, ${p.opus}` : ''} · for {p.writtenFor.toLowerCase()}
                {p.movements ? ' · several movements' : ''} · {shortLicence(p.licence)}
              </span>
              {error?.id === p.id && (
                <span className="libcard__error" role="alert">
                  {error.text}
                </span>
              )}
            </div>
            <button className="btn btn--ghost btn--sm" disabled={busy !== null} onClick={() => void learn(p.id, p.writtenFor)} aria-label={`Learn ${p.title}`}>
              {busy === p.id ? 'Opening…' : 'Learn it'}
            </button>
          </li>
        ))}
      </ul>
      <p className="libcard__foot">
        Typeset by volunteers for the{' '}
        <a href="https://www.mutopiaproject.org" target="_blank" rel="noreferrer">
          Mutopia Project
        </a>
        . Each piece shows its credit and licence when it opens.
      </p>
    </div>
  );
}

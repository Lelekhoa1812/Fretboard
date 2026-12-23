'use client';

import { useState } from 'react';
import { parseChordSymbol } from '@/lib/theory/chords';
import { getTuning } from '@/lib/theory/instruments';
import { pc } from '@/lib/theory/notes';
import { strum } from '@/lib/audio/synth';
import { useProgress } from '@/lib/progress/store';
import type { Arrangement, Level } from '@/lib/songs/arrange';
import { typeset } from '../Typeset';
import { useShell } from '../shell';
import { useWorkbench } from '../state';
import { RhythmPlayer, voiceChords, type Rhythm } from './RhythmPlayer';

const LEVELS: Level[] = ['beginner', 'intermediate', 'advanced', 'expert'];
const LABEL: Record<Level, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', expert: 'Expert' };

export interface SongInput {
  title: string;
  artist?: string;
  key?: string;
  /** The capo the source's chords are written for. */
  capo?: number;
  bpm?: number;
  sourceUrl?: string;
  fromMemory?: boolean;
  sections: Array<{ name: string; chords: string[]; repeats?: number }>;
}

const siteOf = (u: string) => {
  try {
    return new URL(u).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
};

/**
 * A song broken down for learning: sections and chords, one arrangement per
 * level (worked out by the app), playable chips and a groove to strum along.
 */
export interface SourceCheck {
  /** What kind of site it is, e.g. "rated by players". */
  reliability: string;
  confidence: 'high' | 'medium' | 'low';
  agree: number;
  of: number;
  /** The sheet's key checked against a note-for-note tab of the song. */
  tab?: { verdict: 'matches'; line: string };
}

export function SongCard({ song, arrangements, groove, check, tabOffer, onSend, interactive }: { song: SongInput; arrangements: Arrangement[]; groove: Rhythm | null; check?: SourceCheck | null; tabOffer?: { title: string; artist: string; url: string; search?: boolean }; onSend: (t: string) => void; interactive: boolean }) {
  const progress = useProgress();
  const { state, dispatch } = useWorkbench();
  const { revealNeck } = useShell();
  const [level, setLevel] = useState<Level>((progress.level as Level) ?? 'beginner');
  const [section, setSection] = useState(0);
  const a = arrangements.find((x) => x.level === level) ?? arrangements[0];
  if (!a) return null;
  const site = song.sourceUrl ? siteOf(song.sourceUrl) : null;
  const sec = a.sections[Math.min(section, a.sections.length - 1)];

  const play = (sym: string) => {
    const c = parseChordSymbol(sym);
    if (!c) return;
    const v = voiceChords([c], getTuning(state.instrument, state.tuning), state.frets)[0];
    dispatch({ type: 'set', patch: { view: 'chords', rootPc: pc(c.root), chordQuality: c.quality.id, voicingId: v?.id ?? null, range: null, caption: `${song.title}: ${c.label}${a.capo ? ` (shape, capo ${a.capo})` : ''}`, coachNotes: null } });
    if (v) strum(v.notes.map((n) => n.midi + a.capo));
    revealNeck();
  };

  return (
    <section className="song" aria-label={`Song: ${song.title}`}>
      <header className="song__head">
        <h3 className="song__title">{typeset(song.title)}</h3>
        <p className="song__meta">
          {[song.artist, song.key && (song.capo ? `sounds in ${parseChordSymbol(song.key)?.label ?? song.key}, capo ${song.capo}` : `key of ${parseChordSymbol(song.key)?.label ?? song.key}`), song.bpm && `${song.bpm} bpm`].filter(Boolean).join(' · ')}
        </p>
        <p className="song__source">
          {song.fromMemory || !song.sourceUrl ? (
            <span className="song__unverified">From the coach’s memory, not checked against a source</span>
          ) : (
            <>
              Chords from{' '}
              <a href={song.sourceUrl} target="_blank" rel="noopener noreferrer">
                {site}
              </a>
              {check && (
                <span className={`song__trust song__trust--${check.confidence}`}>
                  {' · '}
                  {check.reliability}
                  {' · '}
                  {check.of === 0 ? 'no other source to compare' : check.agree > 0 ? `${check.agree} of ${check.of} other ${check.of === 1 ? 'source agrees' : 'sources agree'}` : `the ${check.of === 1 ? 'other source differs' : `${check.of} other sources differ`}: check against the recording`}
                  {check.tab && <span>{` · ${check.tab.line}`}</span>}
                </span>
              )}
            </>
          )}
        </p>
        {tabOffer && (
          <p className="song__source">
            {tabOffer.search ? 'Search Songsterr for a note-for-note tab: ' : 'Note for note, on Songsterr: '}
            <a href={tabOffer.url} target="_blank" rel="noopener noreferrer">{tabOffer.title}</a>
            {tabOffer.artist ? ` by ${tabOffer.artist}` : ''}
          </p>
        )}
      </header>

      <div className="seg song__levels" role="radiogroup" aria-label="Version for your level">
        {LEVELS.map((lv) => (
          <button key={lv} role="radio" aria-checked={lv === level} className="seg__item" onClick={() => setLevel(lv)}>
            {LABEL[lv]}
          </button>
        ))}
      </div>

      {a.notes.length > 0 && (
        <ul className="song__notes">
          {a.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}

      <div className="song__learn">
        <span className="song__label">Chords to know</span>
        <span className="song__chips">
          {a.chords.map((c) => (
            <button key={c} className="song__chip" onClick={() => play(c)} aria-label={`Show and play ${parseChordSymbol(c)?.label ?? c}`}>
              {parseChordSymbol(c)?.label ?? c}
            </button>
          ))}
        </span>
      </div>

      <ol className="song__sections">
        {a.sections.map((s, i) => (
          <li key={i} className={`song__section ${i === section ? 'is-current' : ''}`}>
            <button className="song__sname" onClick={() => setSection(i)} aria-pressed={i === section} aria-label={`Play along with the ${s.name}`}>
              {s.name}
            </button>
            <span className="song__bar">
              {s.chords.map((c, j) => (
                <button key={j} className="song__chord" onClick={() => play(c)}>
                  {parseChordSymbol(c)?.label ?? c}
                </button>
              ))}
              {(song.sections[i]?.repeats ?? 1) > 1 && <span className="song__times">×{song.sections[i].repeats}</span>}
            </span>
          </li>
        ))}
      </ol>

      {groove && sec && (
        <>
          {/* Named, so the player knows whether the strumming is the sheet's own or a suggested pattern. */}
          <span className="song__label">{groove.name}</span>
          <RhythmPlayer key={`${level}-${section}`} rhythm={{ ...groove, chords: sec.chords }} compact />
        </>
      )}

      {interactive && (
        <div className="song__actions">
          <button className="btn btn--secondary btn--sm" onClick={() => onSend(`Help me with the hardest chord change in the ${level} version of "${song.title}" (chords: ${a.chords.join(', ')}${a.capo ? `, capo ${a.capo}` : ''}).`)}>
            Drill the hardest change
          </button>
          <button className="btn btn--secondary btn--sm" onClick={() => onSend(`Practise "${song.title}" with me: a session on the ${level} version (chords: ${a.chords.join(', ')}${a.capo ? `, capo ${a.capo}` : ''}).`)}>
            Practise this song with me
          </button>
          <button className="btn btn--secondary btn--sm" onClick={() => onSend(`Teach me "${song.title}" as a lesson, ${level} version.`)}>
            Teach it as a lesson
          </button>
        </div>
      )}
    </section>
  );
}

import { readMidi } from './midi';
import type { Score } from './score';

/** What the library route returns for one piece (see app/api/library). */
export interface LibraryFiles {
  title: string;
  composer: string;
  licence: string;
  maintainer?: string;
  url: string;
  files: Array<{ name: string; data: string }>;
}

export interface LibraryOpen {
  original: Score;
  /** A suite's or sonata's movements, in order; absent for a single piece. */
  movements?: Array<{ name: string; score: Score }>;
}

/** The credit the piece's licence asks for: the maintainer, the project and the licence. */
export function libraryCredit(licence: string, maintainer?: string): string {
  const who = maintainer || 'a volunteer';
  return /public domain/i.test(licence) ? `Public domain, typeset by ${who} for the Mutopia Project` : `Typeset by ${who} for the Mutopia Project, ${licence}`;
}

/** "Creative Commons Attribution-ShareAlike 3.0" reads as "CC BY-SA 3.0" in a list. */
export function shortLicence(l: string): string {
  if (/public domain/i.test(l)) return 'Public domain';
  const v = /(\d\.\d)/.exec(l)?.[1] ?? '';
  if (/attribution[- ]sharealike/i.test(l)) return `CC BY-SA ${v}`.trim();
  if (/attribution/i.test(l)) return `CC BY ${v}`.trim();
  return l;
}

const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** The library's instrument names that are one of the app's instruments, with the sound to play them on. */
const WRITTEN_FOR: Record<string, { instrument: string; voice: string }> = {
  guitar: { instrument: 'guitar', voice: 'guitar-nylon' },
  violin: { instrument: 'violin', voice: 'violin' },
  viola: { instrument: 'viola', voice: 'viola' },
  cello: { instrument: 'cello', voice: 'cello' },
};

/**
 * Many library MIDI files never name their instrument, so they read as piano (General MIDI's
 * default). A piece the library lists for one instrument is that instrument's, so the app keeps
 * every note of it on that instrument (bass and melody of a guitar piece) instead of arranging it.
 */
export function asWrittenFor(score: Score, writtenFor?: string): Score {
  const listed = (writtenFor ?? '').trim().toLowerCase();
  // "2 Guitars", "Two violins": a duet (or more) for one instrument, a part for each player.
  const group = /^(\d|two|three|four)\s+([a-z]+?)s$/.exec(listed);
  const w = WRITTEN_FOR[group ? group[2] : listed];
  if (!w || !score.tracks.every((t) => t.instrument === 'piano')) return score;
  const players = group && score.tracks.length > 1;
  const label = w.instrument[0].toUpperCase() + w.instrument.slice(1);
  const own: Score = {
    ...score,
    tracks: score.tracks.map((t, i) => ({ ...t, instrument: w.instrument, voice: w.voice, ...(players ? { name: `${label} ${i + 1}` } : {}) })),
    ...(players ? { ensemble: true } : {}),
  };
  return w.instrument === 'guitar' ? soundingOctave(own) : own;
}

/**
 * Guitar music is written an octave above where it sounds, and some files keep the written pitch,
 * which puts the top of the piece past the 12th fret. Such a piece is moved down to sound where a
 * guitar plays it: whichever octave keeps more notes between the low E and the 12th fret of the
 * high E wins, the file's own on a tie.
 */
export function soundingOctave(score: Score): Score {
  const fits = (shift: number) => score.notes.filter((n) => n.midi + shift >= 40 && n.midi + shift <= 76).length;
  if (fits(-12) <= fits(0)) return score;
  return { ...score, notes: score.notes.map((n) => ({ ...n, midi: n.midi - 12 })) };
}

/** Reads a piece's MIDI files into scores, each carrying the composer, credit and link. */
export function scoresFromLibrary(data: LibraryFiles, writtenFor?: string): LibraryOpen | null {
  const credit = libraryCredit(data.licence, data.maintainer);
  const many = data.files.length > 1;
  const movements: Array<{ name: string; score: Score }> = [];
  for (const [i, f] of data.files.entries()) {
    const r = readMidi(fromBase64(f.data), many ? `${data.title}, movement ${i + 1}` : data.title);
    if ('error' in r) continue;
    movements.push({ name: many ? `Movement ${i + 1}` : f.name, score: { ...asWrittenFor(r.score, writtenFor), info: { composer: data.composer, credit, url: data.url } } });
  }
  if (!movements.length) return null;
  return { original: movements[0].score, movements: movements.length > 1 ? movements : undefined };
}

/** Loads a library piece by its Mutopia id (writtenFor: the instrument the library lists it for); throws an Error whose message can be shown as is. */
export async function loadLibraryScores(id: number, writtenFor?: string): Promise<LibraryOpen> {
  const res = await fetch(`/api/library?id=${id}`, { signal: AbortSignal.timeout(30_000) }).catch(() => {
    throw new Error('The library could not be reached. Try again in a moment.');
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? 'That piece could not be loaded.');
  const open = scoresFromLibrary(data as LibraryFiles, writtenFor);
  if (!open) throw new Error('That piece has no MIDI this app can read.');
  return open;
}

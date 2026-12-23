import { LISTEN_QUALITIES, matchChord } from './detect';
import { chordOnPc, getQuality, parseChordSymbol } from '../theory/chords';
import { mod12, noteFromPc, noteId, noteLabel, parseInterval, pc, type AccidentalPreference as Accidentals } from '../theory/notes';

/**
 * "Play it and I'll listen": judges one chroma frame against the chord a
 * learner was asked to play. The listener can only tell chords apart as well
 * as its templates allow, so the verdict is generous where the audio is
 * genuinely ambiguous (a power chord against its triad, a seventh against
 * its triad) and specific where it is not (wrong root, major against minor).
 */

export type Verdict =
  | { kind: 'match'; heard: string }
  | { kind: 'root'; heard: string; hint: string; notes?: { heard: string; wanted: string } } // right root, other quality
  | { kind: 'other'; heard: string } // a different chord
  | { kind: 'unclear' }; // too quiet or too noisy to say

const QUALITIES = LISTEN_QUALITIES.map((id) => getQuality(id)!);
const semis = (t: string) => parseInterval(t).semitones;

/** Qualities the listener cannot reliably tell from the target: hearing one still counts. */
export const NEAR: Record<string, string[]> = {
  maj: ['5', '6', 'add9', 'maj7', '7'],
  m: ['5', 'm7', 'm6'],
  '7': ['maj', '6', 'add9'],
  m7: ['m', '6'],
  maj7: ['maj', 'm'],
  '5': ['maj', 'm', 'sus2', 'sus4'],
  sus2: ['5', 'add9'],
  sus4: ['5'],
  '6': ['m7', 'maj'],
  m6: ['m', 'm7b5'],
  add9: ['maj', 'sus2'],
  dim: ['m7b5', 'm'],
  m7b5: ['dim', 'm6'],
  aug: [],
};

/** The quality the listener should look for: richer chords reduce to the nearest one it knows. */
function listenable(id: string): string {
  if (LISTEN_QUALITIES.includes(id)) return id;
  const s = getQuality(id)?.formula.map(semis) ?? [];
  const minor = s.includes(3) && !s.includes(4);
  if (s.includes(10)) return minor ? 'm7' : '7';
  if (s.includes(11)) return 'maj7';
  if (s.includes(6) && minor) return 'dim';
  return minor ? 'm' : 'maj';
}

const HINT: Record<string, string> = {
  third: 'the 3rd is what makes it major or minor: check the finger on that string',
  seventh: 'listen for the extra 7th: check that note is fretted, not muted',
  fifth: 'check the 5th: a sharp or flat 5th changes the chord',
  other: 'some notes differ from the chart: play each string on its own to find it',
};

export function judgeChord(chromaVec: number[], target: string, pref: Accidentals = 'sharps'): Verdict {
  const want = parseChordSymbol(target);
  if (!want) return { kind: 'unclear' };
  const rootPc = pc(want.root);
  const wantQ = listenable(want.quality.id);
  const ranked = matchChord(chromaVec, QUALITIES, semis);
  const best = ranked[0];
  if (!best || best.score < 0.6) return { kind: 'unclear' };
  const name = (r: { rootPc: number; quality: string }) => chordOnPc(r.rootPc, getQuality(r.quality)!, pref).label;
  const max = Math.max(...chromaVec) || 1;
  const at = (st: number) => chromaVec[mod12(rootPc + st)] / max;
  /** The exact notes behind a near miss: what sounded, and what the chord needs instead. */
  const noteSwap = (heardSt: number, wantedSt: number) => {
    const tone = (st: number) => want.tones.find((t) => mod12(t.pc - rootPc) === st);
    const wanted = tone(wantedSt)?.label ?? noteLabel(noteFromPc(mod12(rootPc + wantedSt), pref));
    const heardChord = parseChordSymbol(`${noteId(want.root)}${heardSt === 4 ? '' : heardSt === 3 ? 'm' : ''}`);
    const heard = heardChord?.tones.find((t) => mod12(t.pc - rootPc) === heardSt)?.label ?? noteLabel(noteFromPc(mod12(rootPc + heardSt), pref));
    return { heard, wanted };
  };

  // Is the root right? The best reading on the target's root must be close to the best overall.
  const onRoot = ranked.find((r) => r.rootPc === rootPc)!;
  const coreNow = getQuality(wantQ)!.formula.map(semis).filter((x) => x === 0 || x === 3 || x === 4);
  // When another root reads best, the target's root only stands if it is nearly as good and all its core notes ring out.
  const rootStands = best.rootPc === rootPc || (best.score - onRoot.score < 0.02 && coreNow.every((x) => at(x) >= 0.25));
  const wantThird = coreNow.find((x) => x !== 0);
  if (!rootStands && wantThird !== undefined && at(0) >= 0.6 && at(7) >= 0.3) {
    // The root and 5th ring clearly; only the 3rd is wrong: the classic major-for-minor slip.
    const otherThird = wantThird === 3 ? 4 : 3;
    if (at(otherThird) >= 0.3 && at(wantThird) < 0.15)
      return { kind: 'root', heard: chordOnPc(rootPc, getQuality(otherThird === 4 ? 'maj' : 'm')!, pref).label, hint: HINT.third, notes: noteSwap(otherThird, wantThird) };
  }
  if (!rootStands) {
    // Name what was heard simply: a plain triad unless something richer clearly wins.
    const plain = ranked.find((r) => r.rootPc === best.rootPc && (r.quality === 'maj' || r.quality === 'm'));
    return { kind: 'other', heard: name(plain && best.score - plain.score < 0.04 ? plain : best) };
  }

  // Root agrees. Judge the defining notes by their energy, which overtones fool less than templates do.
  const steps = getQuality(wantQ)!.formula.map(semis);
  const third = steps.find((x) => x === 3 || x === 4);
  const heardAs = (q: string) => chordOnPc(rootPc, getQuality(q)!, pref).label;
  // Every note of the triad must sound. A missing root or 3rd means a different chord was played.
  const core = steps.filter((x) => x === 0 || x === third);
  if (core.some((x) => at(x) < 0.15) && best.rootPc !== rootPc) {
    const plain = ranked.find((r) => r.rootPc === best.rootPc && (r.quality === 'maj' || r.quality === 'm'));
    return { kind: 'other', heard: name(plain && best.score - plain.score < 0.04 ? plain : best) };
  }
  if (third !== undefined) {
    const other = third === 3 ? 4 : 3;
    if (at(other) > at(third) * 1.6 + 0.08) return { kind: 'root', heard: heardAs(other === 4 ? 'maj' : 'm'), hint: HINT.third, notes: noteSwap(other, third) };
  } else if (wantQ.startsWith('sus') && Math.max(at(3), at(4)) > 0.55) {
    return { kind: 'root', heard: heardAs(at(4) >= at(3) ? 'maj' : 'm'), hint: 'a sus chord has no 3rd: lift the finger on the 3rd and play the 2nd or 4th instead' };
  }
  const fifth = steps.find((x) => x === 6 || x === 7 || x === 8);
  if (fifth !== undefined && fifth !== 7 && at(7) > at(fifth) * 1.6 + 0.08) return { kind: 'root', heard: heardAs(third === 3 ? 'm' : 'maj'), hint: HINT.fifth, notes: noteSwap(7, fifth) };
  return { kind: 'match', heard: want.label };
}

/** How the learner's chord compares, in plain words, for the card and for the coach. */
export function verdictText(v: Verdict, target: string): string {
  switch (v.kind) {
    case 'match':
      return `That's ${target}. Nicely done.`;
    case 'root':
      return `Close: I hear ${v.heard}, not ${target}${v.notes ? ` (${v.notes.heard} where ${target} needs ${v.notes.wanted})` : ''}. ${v.hint[0].toUpperCase()}${v.hint.slice(1)}.`;
    case 'other':
      return `I'm hearing ${v.heard}. Check the chart for ${target} and try again.`;
    default:
      return 'Strum the whole chord and let it ring.';
  }
}

/**
 * Whether every one of these notes is sounding: what "Wait for me" needs of a chord. Each must
 * stand well above what is left, so noise, which fills every note, is not taken for a chord.
 */
export function hearsAll(chromaVec: number[], midis: number[]): boolean {
  const wanted = new Set(midis.map(mod12));
  const rest = chromaVec.filter((_, i) => !wanted.has(i));
  const background = rest.reduce((a, v) => a + v, 0) / (rest.length || 1);
  return [...wanted].every((pc) => chromaVec[pc] >= 0.25 && chromaVec[pc] >= background * 2.5);
}

export const _test = { listenable, mod12 };

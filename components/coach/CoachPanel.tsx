'use client';

import { useShell } from '../shell';

import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { identifyChord, parseChordSymbol } from '@/lib/theory/chords';
import { getTuning } from '@/lib/theory/instruments';
import { useOnline } from '@/lib/pwa';
import { mod12, noteFromPc, noteLabel, parseNote, pc } from '@/lib/theory/notes';
import { SCALE_BY_ID } from '@/lib/theory/scales';
import { findVoicings } from '@/lib/theory/voicings';
import { computeDisplay } from '@/lib/display';
import { strum } from '@/lib/audio/synth';
import { coachSummary, getProgress, logEvent, restorePlan, savePlan, type Plan } from '@/lib/progress/store';
import { learnerPatchSchema } from '@/lib/coach/learner';
import { coachLearner, rememberLearner } from '@/lib/progress/learner-store';
import { LearnerCard } from './LearnerCard';
import { isDue, recordAnswers, reviewOrder, useMastery } from '@/lib/progress/mastery';
import type { Quiz } from '@/lib/quiz/generate';
import { ChordBox } from '../explore/Explorer';
import { IconTrash, IconCheck, IconClose, IconImage, IconMic, IconReset, IconSend, IconStop, IconTalk } from '../icons';
import { downscaleImage } from '@/lib/image';
import { disableSync, enableSync, pullHistory, pushConversation, removeRemote, syncKey } from '@/lib/history-sync';
import { QuizCard } from './QuizCard';
import { LessonCard, type Lesson } from './LessonCard';
import { ChangesCard } from './ChangesCard';
import { ShapeProse } from './ShapeProse';
import { SessionCard, type Session } from './SessionCard';
import { PlacementCard } from './PlacementCard';
import { TabCard, type TabInput, type TabOutput } from './TabCard';
import { PartCard, type PartCardProps } from './PartCard';
import { LibraryCard, type LibraryHit } from './LibraryCard';
import { FIX_MESSAGE, REASON_LABEL, REASONS, type Reason } from '@/lib/coach/feedback';
import { CUT_NOTE } from '@/lib/agent/guards';
import { SongCard, type SongInput, type SourceCheck } from './SongCard';
import { LevelPicker } from './LevelPicker';
import { AskCard, askLead, askQuestions, type AskOutput } from './AskCard';
import { answeredQuestion } from '@/lib/agent/ask';
import { fitRequest, friendlyError, followTop, nextStepFor, stillThinking } from '@/lib/coach/chat';
import type { Arrangement } from '@/lib/songs/arrange';
import type { Placement } from '@/lib/quiz/placement';
import { PIECES, pieceMessage } from '@/lib/songs/pieces';
import { INSTRUMENT_BY_ID, surfaceName } from '@/lib/theory/instruments';
import { withoutToolMarkup, writtenChips } from '@/lib/agent/markup';
import { typeset } from '../Typeset';
import { RhythmPlayer, type Rhythm } from './RhythmPlayer';
import { currentLesson } from '@/lib/lessons/current';
import { planHandout, printHandout } from '@/lib/lessons/handout';
import { useWorkbench, type WorkbenchState, type Action } from '../state';
import { useDictation } from './useDictation';
import { useVoiceMode, type VoiceAnswer, type VoicePhase } from './useVoiceMode';

const STORE_KEY = 'fretboard.coach.v1';
const HISTORY_KEY = 'fretboard.coach.history.v1';
const PENDING_KEY = 'fretboard.coach.pending.v1';
const newStreamKey = () => {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const pendingKey = () => {
  try {
    return localStorage.getItem(PENDING_KEY);
  } catch {
    return null;
  }
};
const clearPending = () => {
  try {
    localStorage.removeItem(PENDING_KEY);
  } catch {
    /* ignore */
  }
};
const cancelPending = () => {
  const k = pendingKey();
  clearPending();
  if (k) fetch('/api/coach/stream', { method: 'DELETE', headers: { 'x-stream-key': k } }).catch(() => {});
};

interface Saved {
  id: string;
  title: string;
  updated: number;
  messages: UIMessage[];
}
const readHistory = (): Saved[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter((c) => c && typeof c.id === 'string' && Array.isArray(c.messages)) : [];
  } catch {
    return [];
  }
};
const writeHistory = (h: Saved[]) => {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(h.slice(0, 12)));
  } catch {
    /* storage full: history is best-effort */
  }
};
const titleOf = (ms: UIMessage[]) => {
  const t = ms.find((m) => m.role === 'user')?.parts.map((p) => (p.type === 'text' ? p.text : '')).join('') ?? 'Conversation';
  return t.length > 60 ? `${t.slice(0, 57)}…` : t;
};

interface ToolPart {
  type: string;
  toolCallId: string;
  state: string;
  input?: Record<string, unknown>;
  output?: Record<string, any>;
  errorText?: string;
}

const isToolPart = (p: { type: string }): p is ToolPart => p.type.startsWith('tool-');

/** Answers a question card: the coach gets the choices as that tool call's result. */
const AnswerContext = createContext<(toolCallId: string, out: AskOutput) => void>(() => {});

const partKey = (messageId: string, p: ToolPart) => `${messageId}:${p.toolCallId}`;

/**
 * What is safe to keep: complete tool calls only (a stopped answer can leave a
 * call without a result, which the next request cannot send), no reasoning,
 * and only well-formed messages.
 */
/**
 * What goes back to the server: a tab card's notes and text are for the card
 * on screen, and the server drops them before the model sees a result anyway.
 * Sending them made one long song (about 100 KB of notes) fill the request.
 */
function slim(messages: UIMessage[]): UIMessage[] {
  return messages.map((m) => ({
    ...m,
    parts: m.parts.map((p) => {
      // A question the user moved past without answering: the coach still sees it was asked.
      if (isToolPart(p) && p.type === 'tool-ask_user' && p.state === 'input-available') {
        return { ...p, state: 'output-available', output: { answers: [], skipped: true, note: 'The user did not answer on the card; their next message is their answer.' } } as unknown as typeof p;
      }
      if (!isToolPart(p) || p.state !== 'output-available') return p;
      const out = (p as { output?: unknown }).output;
      if (!out || typeof out !== 'object' || !('tab' in out)) return p;
      const { tab: _tab, text: _text, ...rest } = out as Record<string, unknown>;
      return { ...p, output: rest } as typeof p;
    }),
  }));
}

/** Sanitised, slimmed history, plus the photo on the latest message (older photos are not resent). */
function withLastPhoto(messages: UIMessage[]): UIMessage[] {
  const clean = slim(sanitise(messages));
  const last = messages[messages.length - 1];
  const files = last?.role === 'user' ? last.parts.filter((p) => p.type === 'file') : [];
  if (!files.length) return clean;
  const i = clean.findIndex((m) => m.id === last.id);
  if (i < 0) return clean;
  clean[i] = { ...clean[i], parts: [...clean[i].parts, ...files] };
  return clean;
}

function sanitise(messages: unknown): UIMessage[] {
  if (!Array.isArray(messages)) return [];
  return messages
    .filter((m): m is UIMessage => !!m && typeof m === 'object' && typeof (m as UIMessage).id === 'string' && Array.isArray((m as UIMessage).parts) && ((m as UIMessage).role === 'user' || (m as UIMessage).role === 'assistant'))
    .map((m) => ({
      ...m,
      parts: m.parts.filter((p) => p.type !== 'reasoning' && p.type !== 'file' && (p.type as string) !== 'steering-message' && (!isToolPart(p) || p.state === 'output-available' || p.state === 'output-error' || (p.type === 'tool-ask_user' && p.state === 'input-available'))),
    }))
    .filter((m) => m.parts.length > 0);
}

/** Applies a tool result to the workbench. Returns a one-line receipt. */
function applyTool(name: string, out: Record<string, any>, state: WorkbenchState, dispatch: (a: Action) => void, input?: Record<string, any>): void {
  if (!out || out.error || !out.applied) return;
  if (name === 'remember_learner') {
    const { applied: _a, ...patch } = out;
    const parsed = learnerPatchSchema.safeParse(patch);
    if (parsed.success) rememberLearner(parsed.data);
    return;
  }
  if (name === 'show_on_fretboard') {
    const d = out.display;
    if (d.kind === 'chord') {
      const c = parseChordSymbol(d.chord);
      if (!c) return;
      dispatch({
        type: 'set',
        patch: { view: 'chords', rootPc: pc(c.root), chordQuality: c.quality.id, voicingId: d.voicingId ?? null, range: d.range ?? null, caption: d.caption ?? null, coachNotes: null },
      });
    } else if (d.kind === 'scale') {
      const r = parseNote(d.root);
      if (!r) return;
      dispatch({ type: 'set', patch: { view: 'scales', rootPc: pc(r), scaleType: d.scale, voicingId: null, range: d.range ?? null, caption: d.caption ?? null, coachNotes: null } });
    } else if (d.kind === 'notes') {
      const pcs = (d.notes as string[]).map((n) => parseNote(n)).filter(Boolean).map((n) => pc(n!));
      dispatch({ type: 'set', patch: { coachNotes: pcs, range: d.range ?? null, caption: d.caption ?? null } });
    }
  } else if (name === 'show_progression') {
    dispatch({ type: 'set', patch: { progression: out.progression, progressionIndex: 0 } });
  } else if (name === 'set_instrument') {
    dispatch({ type: 'set', patch: { instrument: out.instrument, tuning: out.tuning, voicingId: null } });
  }
  void state;
}

/** A scale as a learner reads it ("A minor pentatonic"), never its internal id ("pentatonicMinor"). */
const scaleName = (root: unknown, id: unknown) => `${typeof root === 'string' ? root : ''} ${SCALE_BY_ID.get(String(id))?.name ?? (id ? String(id) : 'scale')}`.trim();

function receipt(name: string, input: Record<string, any> | undefined, out: Record<string, any> | undefined, surface = 'fretboard'): string | null {
  if (out?.error) return null;
  switch (name) {
    case 'show_on_fretboard': {
      const d = out?.display;
      if (!d) return `Updating the ${surface}`;
      const what = d.kind === 'chord' ? parseChordSymbol(d.chord)?.label ?? d.chord : d.kind === 'scale' ? scaleName(d.root, d.scale) : (d.notes ?? []).join(' ');
      return `Put ${what} on the ${surface}`;
    }
    case 'show_progression':
      return out ? `Loaded “${out.progression.title}” into the player` : 'Loading a progression';
    case 'barre_shape':
      return `Worked out the ${input?.shape ?? ''} shape up the neck`;
    case 'style_guide':
      return `Looked up how ${input?.style ?? 'the style'} is played`;
    case 'lesson_path':
      return `Checked the ${input?.level ?? ''} learning path`;
    case 'show_rhythm':
      return out ? null : 'Writing out the rhythm';
    case 'start_lesson':
      return out ? null : 'Preparing a lesson';
    case 'chord_changes':
      return out ? null : 'Setting up the changes drill';
    case 'practice_session':
      return null;
    case 'find_song':
      return out ? (out.needsChoice ? `Found ${out.versions?.length ?? 'several'} songs called ${input?.title ?? 'that'}` : out.found ? `Read the chords for ${input?.title ?? 'the song'} from ${out.source?.site ?? 'the web'}${out.confidence === 'high' ? ', checked against other sources' : ''}` : out.searched ? `Searched for ${input?.title ?? 'the song'}; no readable chord sheet` : 'Web search is not available') : `Looking up ${input?.title ?? 'the song'}`;
    case 'find_piece': {
      const what = (input?.searches as string[] | undefined)?.join(', ') ?? 'pieces';
      return out ? (out.searched ? `Searched the public-domain library for ${what}; nothing matched` : 'The public-domain library could not be reached') : `Searching the public-domain library for ${what}`;
    }
    case 'web_lookup':
      return out ? (out.searched ? `Searched the web: ${input?.query ?? ''}` : 'Web search is not available') : `Searching the web: ${input?.query ?? ''}`;
    case 'show_song':
      return out ? null : 'Arranging the song';
    case 'show_tab':
      return out ? null : 'Writing out the tab';
    case 'remember_learner':
      return null;
    case 'placement_check':
      return out ? null : 'Preparing a placement check';
    case 'set_instrument':
      return out ? `Switched to ${out.tuningName}` : 'Switching instrument';
    case 'save_practice_plan':
      return out ? null : 'Writing a practice plan';
    case 'lookup_chord':
      return `Checked ${(input?.symbols as string[] | undefined)?.join(', ') ?? 'chord'}`;
    case 'lookup_scale':
      return `Checked ${scaleName(input?.root, input?.scale)}`;
    case 'key_harmony':
      return `Worked out the chords of ${scaleName(input?.tonic, input?.scale ?? 'major')}`;
    case 'identify_chord':
      return 'Named the chord';
    case 'fretboard_notes':
      return 'Read the notes off the neck';
    case 'interval':
      return `Measured ${input?.from ?? ''} to ${input?.to ?? ''}`;
    case 'chord_voicings':
      return `Found fingerings for ${input?.symbol ?? 'the chord'}`;
    default:
      return null;
  }
}

function useStarters(state: WorkbenchState) {
  const mastery = useMastery();
  return useMemo(() => {
    // The skill the learner most needs to revisit, from graded quiz answers.
    const [, due] = reviewOrder(mastery)[0] ?? [];
    const review = due && (isDue(due) || due.right / due.seen < 0.75) ? [`Quiz me again: ${due.label}`] : [];
    const lesson = ['Teach me the next lesson for my level'];
    return [...review, ...lesson, ...base(state)].slice(0, 4);
  }, [state, mastery]);
}

/** Starter questions for the Notes view, in the words of the instrument in hand. */
export function notesStarters(instrument: string, tuning: string): string[] {
  if (instrument === 'piano') return ['What chord am I playing?', 'Show me every C on the keys', 'Teach me the names of the white keys'];
  const strings = getTuning(instrument, tuning).strings;
  const low = noteLabel(noteFromPc(mod12(strings[0]), 'sharps'));
  const where = strings.length > 4 || /^(guitar|bass)/.test(instrument) ? `the low ${low} string` : `the ${low} string`;
  const first = instrument === 'violin' || instrument === 'viola' || instrument === 'cello' ? 'Which note am I playing?' : 'What chord am I holding?';
  return [first, 'Show me every C on the neck', `Teach me the notes on ${where}`];
}

function base(state: WorkbenchState) {
  return (() => {
    const d = computeDisplay(state);
    const name = d.symbol ?? d.title;
    // "C major (Ionian)" reads awkwardly in a question; keep the plain key name.
    const key = d.title.replace(/\s*\(.*\)$/, '');
    // A chord means a shape to fret cleanly on guitar, ukulele or piano, two strings at a time with a
    // bow, and its notes one by one on bass.
    const bowed = INSTRUMENT_BY_ID.get(state.instrument)?.family === 'bowed';
    const howTo = bowed ? `How do I play ${name} as double stops?` : state.instrument.startsWith('bass') ? `How do I outline ${name} on bass?` : `How do I play ${name} cleanly?`;
    if (state.view === 'chords')
      return [howTo, `Which songs use ${name}?`, `Give me an easy progression with ${name}`, 'Make me a 20-minute practice plan for this week'];
    if (state.view === 'scales' || state.view === 'keys')
      return [`Which chords sound best under ${key}?`, `Show me ${key} in one hand position`, `Write a progression in ${key} I can solo over`, 'Make me a 20-minute practice plan for this week'];
    return [...notesStarters(state.instrument, state.tuning), 'Make me a 20-minute practice plan for this week'];
  })();
}

/** "Today", "Yesterday", or a short date. */
function whenLabel(t: number): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((day(new Date()) - day(new Date(t))) / 86_400_000);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  return new Date(t).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' });
}

/** The last prefill acted on: kept outside the panel, which unmounts when another tab is shown. */
let prefillHandled = 0;

export function CoachPanel({ heard, prefill, calm = false }: { heard?: string; prefill?: { text: string; n: number; send?: boolean }; calm?: boolean }) {
  const { state, dispatch } = useWorkbench();
  const online = useOnline();
  const stateRef = useRef(state);
  stateRef.current = state;
  const voiceOn = useRef(false);
  const heardRef = useRef(heard);
  heardRef.current = heard;
  const applied = useRef(new Set<string>());
  const [input, setInput] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const restored = useRef(false);
  const lastResponse = useRef<{ status: number; retryAfter: number }>({ status: 200, retryAfter: 0 });
  const [photo, setPhoto] = useState<string | null>(null);
  const [photoNote, setPhotoNote] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<Saved[]>([]);
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: '/api/coach',
        fetch: async (url, init) => {
          // A request that never arrives has no status; the last one's must not stand in for it.
          lastResponse.current = { status: 0, retryAfter: 0 };
          const res = await fetch(url, init);
          lastResponse.current = { status: res.status, retryAfter: Number(res.headers.get('retry-after') ?? 0) };
          return res;
        },
        prepareReconnectToStreamRequest: () => ({ api: '/api/coach/stream', headers: { 'x-stream-key': pendingKey() ?? '' } }),
        prepareSendMessagesRequest: ({ messages }) => {
          const s = stateRef.current;
          const streamKey = newStreamKey();
          try {
            localStorage.setItem(PENDING_KEY, streamKey);
          } catch {
            /* resuming is best-effort */
          }
          const d = computeDisplay(s);
          return {
            headers: { 'x-stream-key': streamKey },
            body: {
              messages: fitRequest(withLastPhoto(messages.slice(-24))),
              workspace: {
                instrument: s.instrument,
                tuning: s.tuning,
                tuningName: getTuning(s.instrument, s.tuning).name,
                accidentals: s.accidentals,
                view: s.view,
                focus: d.focusText,
                progression: s.progression?.chords,
                heard: heardRef.current,
                lesson: currentLesson(),
                voice: voiceOn.current || undefined,
                practice: coachSummary(getProgress()),
                learner: coachLearner(),
              },
            },
          };
        },
      }),
    [],
  );

  const { messages, sendMessage, status, error, stop: stopLocal, setMessages, regenerate, clearError, resumeStream, addToolOutput } = useChat({
    transport,
    experimental_throttle: 50,
    sendAutomaticallyWhen: answeredQuestion,
  });
  const answer = useCallback((toolCallId: string, output: AskOutput) => {
    void addToolOutput({ tool: 'ask_user', toolCallId, output } as never);
  }, [addToolOutput]);
  const stop = useCallback(() => {
    const last = messages[messages.length - 1];
    const cutId = (status === 'submitted' || status === 'streaming') && last?.role === 'assistant' ? last.id : null;
    const halted = stopLocal();
    cancelPending();
    // The part that arrived stays, and says it was stopped rather than reading as a whole answer.
    if (cutId) void Promise.resolve(halted).then(() => setMessages((ms) => ms.map((m) => (m.id === cutId ? { ...m, metadata: { ...(m.metadata as object | undefined), stopped: true } } : m))));
  }, [stopLocal, messages, status, setMessages]);
  const [restoredOnce, setRestoredOnce] = useState(false);
  const wasBusy = useRef(false);

  // Restore the last conversation; its tool results were already applied.
  useEffect(() => {
    try {
      const saved = sanitise(JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]'));
      for (const m of saved) for (const p of m.parts) if (isToolPart(p)) applied.current.add(partKey(m.id, p));
      if (saved.length) setMessages(saved);
    } catch {
      /* nothing saved, or unreadable */
    }
    restored.current = true;
    setRestoredOnce(true);
  }, [setMessages]);

  // A reload mid-answer: pick the answer up again from the server's replay buffer.
  useEffect(() => {
    if (restoredOnce && pendingKey()) resumeStream().catch(() => clearPending());
  }, [restoredOnce, resumeStream]);

  useEffect(() => {
    if (!restored.current) return;
    if (status === 'submitted' || status === 'streaming') wasBusy.current = true;
    // Saved when a message is sent too, so a reload mid-answer keeps the question.
    if (status === 'ready' || status === 'error' || status === 'submitted') {
      // Only a response that ran in this page clears the marker; on load it is what resumes.
      if (status !== 'submitted' && wasBusy.current) {
        clearPending();
        wasBusy.current = false;
        // Keep the synced copy current after each answer, not only when a new conversation starts.
        const kept = sanitise(messages);
        if (status === 'ready' && kept.length >= 2 && syncKey()) {
          pushConversation({ id: kept[0].id, title: titleOf(kept), updated: Date.now(), messages: kept.slice(-30) }).catch(() => {});
        }
      }
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(sanitise(messages.slice(-30))));
      } catch {
        /* storage full */
      }
    }
  }, [messages, status]);

  // Apply display/tool results as they arrive.
  useEffect(() => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== 'assistant') return;
    for (const p of last.parts) {
      if (!isToolPart(p) || p.state !== 'output-available' || applied.current.has(partKey(last.id, p))) continue;
      applied.current.add(partKey(last.id, p));
      applyTool(p.type.slice(5), p.output ?? {}, stateRef.current, dispatch, p.input);
    }
  }, [messages, dispatch]);

  // Follows an answer as it grows until its first line reaches the top, then holds still to be read.
  // Scrolling up by hand lets go until the next message.
  const following = useRef(true);
  useEffect(() => {
    following.current = true;
  }, [messages.length]);
  useEffect(() => {
    const list = listRef.current;
    if (!list || !following.current) return;
    const all = list.querySelectorAll<HTMLElement>('.msg');
    const last = all[all.length - 1];
    const answerTop = last?.classList.contains('msg--coach') ? list.scrollTop + last.getBoundingClientRect().top - list.getBoundingClientRect().top : null;
    const top = followTop({ scrollTop: list.scrollTop, scrollHeight: list.scrollHeight, clientHeight: list.clientHeight, answerTop });
    if (top !== null) list.scrollTo({ top });
  }, [messages, status]);
  const letGo = () => {
    following.current = false;
  };

  const busy = status === 'submitted' || status === 'streaming';
  const lastUser = messages.map((m) => m.role).lastIndexOf('user');

  // After a 429 or 503, hold retries until the server's Retry-After has passed.
  useEffect(() => {
    if (!error) return;
    const { status: code, retryAfter } = lastResponse.current;
    if ((code === 429 || code === 503) && retryAfter > 0) setWaitUntil(Date.now() + retryAfter * 1000);
  }, [error]);
  useEffect(() => {
    if (waitUntil <= Date.now()) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [waitUntil]);
  const waitSecs = Math.max(0, Math.ceil((waitUntil - now) / 1000));
  const errorCode = error ? lastResponse.current.status : 200;
  const nextStep = nextStepFor(errorCode);
  // A question left without an answer (stopped early, or the page closed on it) keeps a way to get one.
  const lastMessage = messages[messages.length - 1];
  const unanswered = !busy && !error && lastMessage?.role === 'user';
  const [offerAnswer, setOfferAnswer] = useState(false);
  useEffect(() => {
    if (!unanswered) return setOfferAnswer(false);
    const t = window.setTimeout(() => setOfferAnswer(true), 800); // past the moment between sending and starting
    return () => window.clearTimeout(t);
  }, [unanswered]);
  const [answered, setAnswered] = useState(false);
  useEffect(() => {
    if (busy) setAnswered(true);
  }, [busy]);
  const send = useCallback(
    (text: string) => {
      const t = text.trim();
      if ((!t && !photo) || busy) return;
      clearError();
      if (photo) sendMessage({ text: t || 'What can you tell me about this?', files: [{ type: 'file', mediaType: 'image/jpeg', url: photo }] });
      else sendMessage({ text: t });
      logEvent({ type: 'coach', chars: t.length });
      setInput('');
      setPhoto(null);
      setPhotoNote('');
    },
    [busy, photo, sendMessage, clearError],
  );

  /** Moves the current conversation into saved history (replacing any copy of itself). */
  const [syncOn, setSyncOn] = useState(false);
  const [syncNote, setSyncNote] = useState('');
  useEffect(() => setSyncOn(Boolean(syncKey())), []);

  const archive = useCallback(() => {
    const kept = sanitise(messages);
    if (kept.length < 2) return;
    const id = kept[0].id;
    const entry = { id, title: titleOf(kept), updated: Date.now(), messages: kept.slice(-30) };
    writeHistory([entry, ...readHistory().filter((c) => c.id !== id)]);
    if (syncKey()) pushConversation(entry).catch(() => setSyncNote('Could not sync this conversation. It is still saved on this device.'));
  }, [messages]);

  const editLast = useCallback(
    (index: number) => {
      const m = messages[index];
      if (!m || busy) return;
      const text = m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
      const file = m.parts.find((p): p is Extract<typeof p, { type: 'file' }> => p.type === 'file');
      stop();
      clearError();
      setMessages(messages.slice(0, index));
      setInput(text);
      setPhoto(file?.url ?? null);
      requestAnimationFrame(() => inputRef.current?.focus());
    },
    [messages, busy, stop, setMessages, clearError],
  );

  /** Starts afresh. The conversation so far goes to History; a question it could not take moves to the new one. */
  const startNew = (draft = '') => {
    stop();
    archive();
    setMessages([]);
    clearError();
    setAnswered(false);
    applied.current.clear();
    try {
      localStorage.removeItem(STORE_KEY);
    } catch {
      /* ignore */
    }
    if (draft) setInput(draft);
  };

  const dictation = useDictation({
    onText: (t) => setInput(t),
    onFinal: (t) => send(t),
  });

  // The newest answer, for voice mode to read aloud as it streams.
  const lastAssistant = useMemo(() => [...messages].reverse().find((m) => m.role === 'assistant') ?? null, [messages]);
  const voiceAnswer = useMemo<VoiceAnswer | null>(() => {
    const last = messages[messages.length - 1];
    // The request failed before any answer began: report that rather than wait forever.
    if (status === 'error' && last?.role === 'user') return { id: `failed-${last.id}`, text: '', final: true, failed: true };
    if (!lastAssistant) return null;
    const text = lastAssistant.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
    return { id: lastAssistant.id, text, final: status === 'ready' || status === 'error', failed: status === 'error' };
  }, [messages, lastAssistant, status]);
  // Spoken names of the open strings ("E", "A", …; flats as words would read badly, so sharps are spelled out).
  const openStrings = useMemo(
    () => getTuning(state.instrument, state.tuning).strings.map((m) => noteLabel(noteFromPc(mod12(m), state.accidentals)).replace('♭', ' flat').replace('♯', ' sharp')),
    [state.instrument, state.tuning, state.accidentals],
  );
  const voice = useVoiceMode({
    onUtterance: (t) => send(t),
    onInterrupt: () => stop(),
    answer: voiceAnswer,
    lastAnswerId: lastAssistant?.id ?? null,
    strings: openStrings,
  });
  voiceOn.current = voice.active;

  const starters = useStarters(state);

  // A request made in full elsewhere (Teach me) is sent at once; one to finish (a plan) fills the box.
  // Each prefill is handled once, even when the panel mounts again on a phone's tab switch.
  useEffect(() => {
    if (!prefill || prefillHandled === prefill.n) return;
    prefillHandled = prefill.n;
    if (prefill.send && !busy) {
      send(prefill.text);
      return;
    }
    setInput(prefill.text);
    requestAnimationFrame(() => inputRef.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  return (
    <section className="coach" aria-label="Coach">
      <div className="panel-head">
        <h2 className="panel-title">Coach</h2>
        {messages.length > 0 && (
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => startNew()}
          >
            <IconReset width={16} height={16} /> New conversation
          </button>
        )}
        <button
          className="btn btn--ghost btn--sm"
          aria-expanded={showHistory}
          onClick={() => {
            setHistory(readHistory());
            setShowHistory((v) => !v);
            if (syncKey()) {
              pullHistory()
                .then((remote) => {
                  const local = readHistory();
                  const byId = new Map(local.map((c) => [c.id, c]));
                  for (const r of remote) if (!byId.has(r.id) || byId.get(r.id)!.updated < r.updated) byId.set(r.id, r as Saved);
                  const merged = [...byId.values()].sort((a, b) => b.updated - a.updated).slice(0, 12);
                  writeHistory(merged);
                  setHistory(merged);
                  setSyncNote('');
                })
                .catch(() => setSyncNote('Could not reach synced history. Showing this device only.'));
            }
          }}
        >
          History
        </button>
      </div>
      {showHistory && (
        <ul className="history" aria-label="Earlier conversations">
          {history.length === 0 && <li className="history__empty">No past conversations yet.</li>}
          {history.map((c) => (
            <li key={c.id} className="history__row">
              <button
                className="history__open"
                onClick={() => {
                  stop();
                  archive();
                  for (const m of c.messages) for (const p of m.parts) if (isToolPart(p)) applied.current.add(partKey(m.id, p));
                  const rest = readHistory().filter((x) => x.id !== c.id);
                  writeHistory(rest);
                  // Open means current, not saved: drop the server copy too, or the next pull brings it back.
                  if (syncKey()) removeRemote(c.id).catch(() => {});
                  clearError();
                  setMessages(c.messages);
                  setShowHistory(false);
                }}
              >
                <span className="history__title">{c.title}</span>
                <span className="history__when">{whenLabel(c.updated)}</span>
              </button>
              <button
                className="history__delete"
                aria-label={`Delete conversation: ${c.title}`}
                title="Delete"
                onClick={() => {
                  const rest = readHistory().filter((x) => x.id !== c.id);
                  writeHistory(rest);
                  setHistory(rest);
                  if (syncKey()) removeRemote(c.id).catch(() => setSyncNote('Could not delete the synced copy. Try again.'));
                }}
              >
                <IconTrash width={16} height={16} />
              </button>
            </li>
          ))}
          <li className="history__sync">
            <label className="history__sync-label">
              <input
                type="checkbox"
                checked={syncOn}
                onChange={(e) => {
                  if (e.target.checked) {
                    enableSync();
                    setSyncOn(true);
                    const local = readHistory();
                    Promise.all(local.map((c) => pushConversation(c))).catch(() => setSyncNote('Could not sync. Your history is still on this device.'));
                  } else {
                    removeRemote()
                      .catch(() => {})
                      .finally(() => {
                        disableSync();
                        setSyncOn(false);
                        setSyncNote('Synced copies deleted from the server.');
                      });
                  }
                }}
              />
              <span>Keep a copy of my chats online</span>
            </label>
            <p className="history__hint">Kept on the server for 90 days, so they are here when you come back. Turning this off deletes the online copy.</p>
            {syncNote && <p className="practice__note" role="status">{syncNote}</p>}
          </li>
        </ul>
      )}

      <div className="coach__log" ref={listRef} role="log" aria-label="Conversation with the coach" aria-busy={busy} tabIndex={0}
        onWheel={(e) => e.deltaY < 0 && letGo()}
        onTouchMove={letGo}
        onKeyDown={(e) => ['ArrowUp', 'PageUp', 'Home'].includes(e.key) && letGo()}
      >
        {messages.length === 0 ? (
          <div className="coach__empty">
            <p className="coach__intro">
              Ask anything about your instrument. The coach sees what you have open, and it can be wrong, so check anything important against the {surfaceName(state.instrument)}.
            </p>
            {/* On a first visit the welcome card is the one thing to do; starters and pieces join once it is answered. */}
            {!calm && (
              <>
                <LearnerCard onSend={send} />
                <ul className="starters">
                  {starters.map((s) => (
                    <li key={s}>
                      <button className="starter" onClick={() => send(s)}>
                        {s}
                      </button>
                    </li>
                  ))}
                </ul>
                {/* The starters are the first step; the coach's pieces wait behind one line rather than filling its first screen. */}
                <details className="coach__pieces disclosure">
                  <summary className="pieces__title" id="pieces-title">
                    Pieces the coach can teach · {PIECES.length}
                  </summary>
                  <ul className="pieces" aria-labelledby="pieces-title">
                    {PIECES.map((p) => (
                      <li key={p.title}>
                        <button className="piece" onClick={() => send(pieceMessage(p, state.instrument, INSTRUMENT_BY_ID.get(state.instrument)?.name))}>
                          <span className="piece__name">{p.title}</span>
                          <span className="piece__by">{p.by}</span>
                          <span className="piece__style">{state.instrument === 'guitar' ? p.style : `Arranged for ${INSTRUMENT_BY_ID.get(state.instrument)?.name.toLowerCase() ?? 'your instrument'} by the coach`}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              </>
            )}
          </div>
        ) : (
          <AnswerContext.Provider value={answer}>
          {messages.map((m, i) => (
            <Message
              key={m.id}
              message={m}
              last={i === messages.length - 1}
              busy={busy}
              failed={!!error}
              onSend={send}
              onRegenerate={() => regenerate()}
              onEdit={!busy && i === lastUser ? () => editLast(i) : undefined}
            />
          ))}
          </AnswerContext.Provider>
        )}
        {busy && stillThinking(lastMessage) && (
          <p className="coach__thinking">
            Thinking… <Elapsed />
          </p>
        )}
        {offerAnswer && (
          <div className="msg__cut msg__cut--calm">
            <span>This question has no answer yet.</span>
            <button className="btn btn--secondary btn--sm" onClick={() => regenerate()}>
              Get an answer
            </button>
          </div>
        )}
        {error && (
          <div className="coach__error" role="alert">
            <p>{friendlyError(error, errorCode, online)}</p>
            {nextStep === 'retry' ? (
              <button className="btn btn--secondary btn--sm" disabled={waitSecs > 0} onClick={() => regenerate()}>
                {waitSecs > 0 ? `Try again in ${waitSecs} s` : 'Try again'}
              </button>
            ) : nextStep === 'edit' && lastUser >= 0 ? (
              <button className="btn btn--secondary btn--sm" onClick={() => editLast(lastUser)}>
                Edit your message
              </button>
            ) : (
              <button className="btn btn--secondary btn--sm" onClick={() => startNew(lastMessage?.role === 'user' ? lastMessage.parts.map((p) => (p.type === 'text' ? p.text : '')).join('') : '')}>
                Start a new conversation
              </button>
            )}
          </div>
        )}
      </div>

      <p className="sr-only" role="status">
        {status === 'submitted' ? 'The coach is thinking' : status === 'streaming' ? 'The coach is answering' : error ? 'The coach could not answer' : answered && lastMessage?.role === 'assistant' ? ((lastMessage.metadata as { stopped?: boolean } | undefined)?.stopped ? 'Answer stopped' : 'Answer ready') : ''}
      </p>
      {!online && (
        <p className="notice coach__offline" role="status">
          You are offline. The coach needs a connection; the neck, tuner, metronome and practice still work.
        </p>
      )}
      {photo && (
        <div className="attach">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="Photo to send" className="attach__img" width={56} height={56} />
          <p className="attach__note">This photo is sent to the AI provider with your message. It is not stored.</p>
          <button className="link" onClick={() => setPhoto(null)}>
            Remove
          </button>
        </div>
      )}
      {voice.active ? (
        <VoiceBar voice={voice} />
      ) : (
      <form
        className="composer"
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <label htmlFor="coach-input" className="sr-only">
          Message the coach
        </label>
        <textarea
          id="coach-input"
          ref={inputRef}
          className="composer__input"
          rows={1}
          placeholder={dictation.listening ? 'Listening…' : 'Ask the coach'}
          value={input}
          maxLength={16000}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(input);
            }
          }}
        />
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const url = await downscaleImage(f);
            if (url) {
              setPhoto(url);
              setPhotoNote('');
            } else setPhotoNote('That file could not be used as a photo. Try a JPEG or PNG.');
          }}
        />
        <div className="composer__tools">
        <LevelPicker />
        <button type="button" className="icon-btn" aria-label="Attach a photo of a chord chart or tab (labels read best)" onClick={() => fileRef.current?.click()}>
          <IconImage />
        </button>
        {dictation.supported && (
          <button
            type="button"
            className="icon-btn"
            aria-pressed={dictation.listening}
            aria-label={dictation.listening ? 'Stop dictation' : 'Speak your question'}
            onClick={() => (dictation.listening ? dictation.stop() : dictation.start())}
          >
            <IconMic />
          </button>
        )}
        {voice.supported && (
          <button
            type="button"
            className="btn btn--ghost btn--sm composer__talk"
            title="Talk with the coach hands-free"
            onClick={() => {
              dictation.stop();
              void voice.start();
            }}
          >
            {/* Beside the dictation microphone, a second sound icon alone could not say what it does. */}
            <IconTalk aria-hidden width={16} height={16} /> Talk
          </button>
        )}
        {busy ? (
          <button type="button" className="icon-btn icon-btn--primary composer__send" aria-label="Stop the answer" onClick={() => stop()}>
            <IconStop />
          </button>
        ) : (
          <button type="submit" className="icon-btn icon-btn--primary composer__send" aria-label="Send" disabled={!input.trim() && !photo}>
            <IconSend />
          </button>
        )}
        </div>
      </form>
      )}
      {photoNote && <p className="composer__note" role="status">{photoNote}</p>}
      {dictation.error && <p className="composer__note" role="status">{dictation.error}</p>}
    </section>
  );
}

const PHASE_LABEL: Record<VoicePhase, string> = {
  off: '',
  listening: 'Listening',
  hearing: 'Hearing you',
  transcribing: 'Working out what you said',
  thinking: 'Thinking',
  speaking: 'Speaking',
  paused: 'Paused',
};

function VoiceBar({ voice }: { voice: ReturnType<typeof useVoiceMode> }) {
  const { phase, partial, level, error, rate, bargeIn, lastLatency } = voice;
  const talking = phase === 'speaking' || phase === 'thinking';
  const hint =
    phase === 'listening'
      ? 'Ask anything. Pause when you are done.'
      : phase === 'speaking'
        ? bargeIn
          ? 'Talk over the coach to interrupt.'
          : 'Press Stop to interrupt.'
        : phase === 'paused'
          ? (error ?? 'Mic resting. Press Talk.')
          : phase === 'thinking'
            ? 'Got it.'
            : '';
  return (
    <div className="voice" role="group" aria-label="Voice conversation">
      <div className="voice__main">
        <span
          className="voice__orb"
          data-phase={phase}
          style={{ ['--lvl' as string]: Math.min(1, level * 12).toFixed(2) }}
          aria-hidden="true"
        />
        <div className="voice__text">
          <p className="voice__state" role="status">
            {PHASE_LABEL[phase]}
          </p>
          <p className="voice__line">{partial && phase !== 'paused' ? `“${partial}”` : hint}</p>
        </div>
        <div className="voice__actions">
          {talking ? (
            <button type="button" className="btn btn--sm" onClick={voice.interrupt}>
              <IconStop width={16} height={16} /> Stop
            </button>
          ) : phase === 'paused' ? (
            <button type="button" className="btn btn--sm btn--primary" onClick={voice.resume}>
              <IconMic width={16} height={16} /> Talk
            </button>
          ) : phase === 'hearing' ? (
            <button type="button" className="btn btn--sm" onClick={voice.sendNow}>
              <IconSend width={16} height={16} /> Done
            </button>
          ) : null}
          <button type="button" className="icon-btn" aria-label="End voice conversation" title="End voice conversation" onClick={voice.end}>
            <IconClose />
          </button>
        </div>
      </div>
      <details className="voice__opts">
        <summary>
          Voice settings
          {lastLatency?.firstAudioMs != null && (
            <span className="voice__lat">Last reply began {(lastLatency.firstAudioMs / 1000).toFixed(1)} s after you stopped</span>
          )}
        </summary>
        <label className="voice__opt">
          <span>Voice speed</span>
          <select value={rate} onChange={(e) => voice.setRate(Number(e.target.value))}>
            <option value={0.85}>Slower</option>
            <option value={1}>Normal</option>
            <option value={1.15}>Faster</option>
          </select>
        </label>
        <label className="voice__opt">
          <input type="checkbox" checked={bargeIn} onChange={(e) => voice.setBargeIn(e.target.checked)} />
          <span>Interrupt by talking (best with headphones)</span>
        </label>
      </details>
    </div>
  );
}

function Message({
  message,
  last,
  busy,
  failed = false,
  onSend,
  onRegenerate,
  onEdit,
}: {
  message: UIMessage;
  last: boolean;
  busy: boolean;
  failed?: boolean;
  onSend: (t: string) => void;
  onRegenerate: () => void;
  onEdit?: () => void;
}) {
  if (message.role === 'user') {
    // The learning path names its unit for the coach ("(unit b1-neck)"); the learner reads their words only.
    const text = message.parts.map((p) => (p.type === 'text' ? p.text : '')).join('').replace(/\s*\(unit [\w-]+\)(?=\.?$)/, '');
    const photos = message.parts.filter((p): p is Extract<typeof p, { type: 'file' }> => p.type === 'file');
    return (
      <div className="msg msg--user">
        {photos.map((f, i) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={i} src={f.url} alt="Photo you sent" className="msg__photo" width={240} height={180} />
        ))}
        <p>{text}</p>
        {onEdit && (
          <button className="link msg__edit" onClick={onEdit}>
            Edit
          </button>
        )}
      </div>
    );
  }
  const text = message.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
  // An answer the connection cut short says so as an error, with a way to carry on, not as prose.
  const cut = text.includes(CUT_NOTE);
  const uncut = (t: string) => (cut ? t.replace(`_${CUT_NOTE}_`, '').trimEnd() : t);
  const stopped = !(last && busy) && !!(message.metadata as { stopped?: boolean } | undefined)?.stopped;
  const followups = last && !busy ? followupsOf(message) : [];
  // Chips a model wrote as JSON text instead of calling offer_followups.
  if (last && !busy && !followups.length) followups.push(...writtenChips(text).chips);
  // A question card shows its own options; a lead-in that lists them again is cut to its opening.
  const ask = message.parts.find((p) => p.type === 'tool-ask_user') as ToolPart | undefined;
  const askQs = ask ? askQuestions(ask.input) : [];
  return (
    <div className="msg msg--coach">
      {message.parts.map((p, i) => {
        if (p.type === 'text') {
          return p.text ? (
            <div key={i} className="prose">
              <ShapeProse text={uncut(askQs.length ? askLead(writtenChips(withoutToolMarkup(p.text)).text, askQs) : writtenChips(withoutToolMarkup(p.text)).text)} onSend={onSend} interactive={last && !busy} />
            </div>
          ) : null;
        }
        // A step cut off by Stop or a dropped connection never finishes: it is not shown as still running.
        if (isToolPart(p) && !(last && busy) && !p.state.startsWith('output-') && p.type !== 'tool-ask_user') return null;
        if (isToolPart(p)) return <ToolView key={p.toolCallId} part={p} onSend={onSend} last={last} />;
        return null;
      })}
      {followups.length > 0 && (
        <ul className="chips" aria-label="Suggested next steps">
          {followups.map((f) => (
            <li key={f.label}>
              <button className="chip" onClick={() => onSend(f.message)}>
                {f.label}
              </button>
            </li>
          ))}
        </ul>
      )}
      {cut && (
        <div className="msg__cut" role="alert">
          <span>The connection dropped before this answer finished.</span>
          {last && !busy && (
            <button className="btn btn--secondary btn--sm" onClick={() => onSend('Carry on from where you stopped.')}>
              Carry on
            </button>
          )}
        </div>
      )}
      {stopped && !cut && (
        <div className="msg__cut msg__cut--calm">
          <span>You stopped this answer.</span>
          {last && (
            <button className="btn btn--secondary btn--sm" onClick={() => (text ? onSend('Carry on from where you stopped.') : onRegenerate())}>
              {text ? 'Carry on' : 'Try again'}
            </button>
          )}
        </div>
      )}
      {/* A reply the error below cut short is not an answer to copy or rate; the error's Try again is the one next step. */}
      {text && !(last && (busy || failed)) && <MessageActions id={message.id} text={uncut(text)} canRegenerate={last} onRegenerate={onRegenerate} onSend={onSend} cut={cut || stopped} />}
    </div>
  );
}

function followupsOf(m: UIMessage): { label: string; message: string }[] {
  for (const p of m.parts) {
    if (isToolPart(p) && p.type === 'tool-offer_followups' && Array.isArray(p.input?.options)) {
      return (p.input!.options as { label?: unknown; message?: unknown }[])
        .filter((o) => typeof o.label === 'string' && typeof o.message === 'string')
        .slice(0, 3) as { label: string; message: string }[];
    }
  }
  return [];
}

const FEEDBACK_KEY = 'fretboard.feedback.v1';
function logFeedback(id: string, value: 'up' | 'down', reason?: Reason) {
  try {
    const all = JSON.parse(localStorage.getItem(FEEDBACK_KEY) ?? '{}');
    all[id] = { value, reason, t: Date.now() };
    const keep = Object.entries(all).slice(-200);
    localStorage.setItem(FEEDBACK_KEY, JSON.stringify(Object.fromEntries(keep)));
  } catch {
    /* feedback is best-effort */
  }
  // Only the verdict and reason go to the server, never the conversation.
  void fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: id.slice(0, 80), value, reason }), keepalive: true }).catch(() => {});
}

function MessageActions({ id, text, canRegenerate, onRegenerate, onSend, cut }: { id: string; text: string; canRegenerate: boolean; onRegenerate: () => void; onSend?: (t: string) => void; cut?: boolean }) {
  const { toast } = useShell();
  const [vote, setVote] = useState<'up' | 'down' | null>(null);
  const [reason, setReason] = useState<Reason | null>(null);
  return (
    <div className="msg__actions" role="group" aria-label="Answer actions">
      <button
        className="link"
        onClick={() =>
          navigator.clipboard
            ?.writeText(text)
            .then(() => toast('Copied'))
            .catch(() => toast('Could not copy'))
        }
      >
        Copy
      </button>
      {canRegenerate && (
        <button className="link" onClick={onRegenerate}>
          Try again
        </button>
      )}
      {!cut && (
      <>
      <button
        className="link"
        aria-pressed={vote === 'up'}
        onClick={() => {
          setVote('up');
          logFeedback(id, 'up');
        }}
      >
        {vote === 'up' ? 'Helpful ✓' : 'Helpful'}
      </button>
      <button
        className="link"
        aria-pressed={vote === 'down'}
        onClick={() => {
          setVote('down');
          setReason(null);
          logFeedback(id, 'down');
        }}
      >
        {vote === 'down' ? 'Not right ✓' : 'Not right'}
      </button>
      </>
      )}
      {vote === 'down' && (
        <div className="msg__why" role="group" aria-label="What was wrong?">
          {reason === null ? (
            <>
              <span className="msg__whyq">What was wrong?</span>
              {REASONS.map((r) => (
                <button
                  key={r}
                  className="chip chip--sm"
                  onClick={() => {
                    setReason(r);
                    logFeedback(id, 'down', r);
                  }}
                >
                  {REASON_LABEL[r]}
                </button>
              ))}
            </>
          ) : (
            <>
              <span className="msg__whyq" role="status">Thanks, noted: {REASON_LABEL[reason].toLowerCase()}.</span>
              {canRegenerate && onSend && (
                <button className="chip chip--sm" onClick={() => onSend(FIX_MESSAGE[reason])}>
                  Ask the coach to fix it
                </button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function ToolView({ part, onSend, last }: { part: ToolPart; onSend: (t: string) => void; last: boolean }) {
  const name = part.type.slice(5);
  const { state, dispatch } = useWorkbench();
  const { revealNeck } = useShell();
  const done = part.state === 'output-available';
  if (name === 'offer_followups') return null;
  if (name === 'ask_user') return <AskTool part={part} last={last} />;
  if (name === 'chord_from_frets' && done && !part.output?.error && Array.isArray(part.input?.frets)) {
    return <FretsCard initial={part.input!.frets as (number | null)[]} instrument={part.input?.instrument as string | undefined} tuning={part.input?.tuning as string | undefined} />;
  }
  if (name === 'save_practice_plan') return done && !part.output?.error && part.input ? <PlanCard input={part.input} /> : done ? null : <div className="receipt receipt--pending"><span className="receipt__dot" aria-hidden /><span>Writing a practice plan…</span><Elapsed /></div>;
  if (name === 'create_quiz' && done && part.output?.quiz) {
    return <QuizCard quiz={part.output.quiz as Quiz} onDone={(summary) => onSend(summary)} record={recordAnswers} interactive={last} />;
  }
  if (name === 'show_rhythm' && done && part.output?.rhythm) {
    return <RhythmPlayer rhythm={part.output.rhythm as Rhythm} />;
  }
  if (name === 'chord_changes' && done && part.output?.applied && Array.isArray(part.input?.chords)) {
    return (
      <>
        <ChangesCard chords={part.input!.chords as [string, string]} onAsk={onSend} interactive={last} />
        {typeof part.input?.tip === 'string' && <p className="changes__tip">{typeset(part.input.tip as string)}</p>}
      </>
    );
  }
  // Piano, bass and bowed strings: the song or piece written out as that instrument's part.
  if ((name === 'show_song' || name === 'show_tab') && done && part.output?.applied && part.input && part.output.parts) {
    const inp = part.input as { title: string; artist?: string; composer?: string };
    const out = part.output as { parts: PartCardProps['parts']; instrument: string; level?: PartCardProps['level']; yourLevel?: PartCardProps['level']; notes?: string[]; fromMemory?: boolean; from?: { site: string; url: string } };
    return <PartCard title={inp.title} by={inp.artist ?? inp.composer} instrument={out.instrument} parts={out.parts} level={out.level ?? out.yourLevel} notes={out.notes} fromMemory={out.fromMemory} source={out.from ?? null} interactive={last} />;
  }
  if (name === 'show_song' && done && part.output?.applied && part.input) {
    return <SongCard song={{ ...(part.input as unknown as SongInput), ...(typeof part.output.key === 'string' ? { key: part.output.key } : {}), fromMemory: typeof part.output.fromMemory === 'boolean' ? part.output.fromMemory : (part.input as unknown as SongInput).fromMemory }} arrangements={part.output.arrangements as Arrangement[]} groove={(part.output.groove ?? null) as Rhythm | null} check={(part.output.check ?? null) as SourceCheck | null} tabOffer={part.output.tabOffer as { title: string; artist: string; url: string; search?: boolean } | undefined} onSend={onSend} interactive={last} />;
  }
  if (name === 'show_tab' && done && part.output?.applied && part.input) {
    return <TabCard input={part.input as unknown as TabInput} output={part.output as unknown as TabOutput} onSend={onSend} interactive={last} />;
  }
  if (name === 'find_piece' && done && Array.isArray(part.output?.pieces) && part.output.pieces.length) {
    return <LibraryCard pieces={part.output.pieces as LibraryHit[]} widened={part.output.widened === true} />;
  }
  if (name === 'placement_check' && done && part.output?.placement) {
    return <PlacementCard placement={part.output.placement as Placement} onSend={onSend} interactive={last} />;
  }
  if (name === 'practice_session') {
    if (done && part.output?.applied && part.input) return <SessionCard session={part.input as unknown as Session} extras={(part.output.extras ?? []) as Array<{ rhythm?: Rhythm; quiz?: Quiz }>} onSend={onSend} interactive={last} />;
    if (!done) return <div className="receipt receipt--pending"><span className="receipt__dot" aria-hidden /><span>Building your practice session…</span><Elapsed /></div>;
  }
  if (name === 'start_lesson' && done && !part.output?.error && part.input) {
    return <LessonCard lesson={part.input as unknown as Lesson} onSend={onSend} interactive={last} />;
  }
  if (name === 'show_chord_options' && done && part.output?.options) {
    return <ChordOptions options={part.output.options} />;
  }
  const text = receipt(name, part.input, part.output, surfaceName(state.instrument));
  if (part.state === 'output-error' || part.output?.error) return null;
  if (!text) return null;
  const reapply = done && ['show_on_fretboard', 'show_progression', 'set_instrument'].includes(name);
  return (
    <div className={`receipt ${done ? '' : 'receipt--pending'}`}>
      {done ? <IconCheck width={16} height={16} /> : <span className="receipt__dot" aria-hidden />}
      <span>{done ? text : `${text}…`}</span>
      {!done && <Elapsed />}
      {reapply && (
        <button className="link" onClick={() => {
            applyTool(name, part.output!, state, dispatch, part.input);
            revealNeck();
          }}>
          Show again
        </button>
      )}
    </div>
  );
}

/** Seconds a slow step has been running, shown after five so a long lookup does not look stuck. */
function Elapsed() {
  const [secs, setSecs] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const id = window.setInterval(() => setSecs(Math.floor((Date.now() - t0) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, []);
  return secs >= 5 ? <span className="receipt__time" aria-hidden>{secs} s</span> : null;
}

function ChordOptions({ options }: { options: { symbol: string; why: string; voicingId?: string }[] }) {
  const { state, dispatch } = useWorkbench();
  const { revealNeck } = useShell();
  const tuning = getTuning(state.instrument, state.tuning);
  return (
    <ul className="options">
      {options.map((o, i) => {
        const c = parseChordSymbol(o.symbol);
        if (!c) return null;
        const v = findVoicings(c, tuning, { limit: 10 }).find((x) => x.id === o.voicingId) ?? findVoicings(c, tuning, { limit: 1 })[0];
        return (
          <li key={`${o.symbol}:${i}`}>
            <button
              className="option"
              onClick={() => {
                dispatch({ type: 'set', patch: { view: 'chords', rootPc: pc(c.root), chordQuality: c.quality.id, voicingId: v?.id ?? null, range: null, caption: o.why, coachNotes: null } });
                if (v) strum(v.notes.map((n) => n.midi));
                revealNeck();
              }}
            >
              {v && <ChordBox voicing={v} strings={v.frets.length} />}
              <span className="option__text">
                <span className="option__name">{c.label}</span>
                <span className="option__why">{o.why}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** A proposed plan. It reaches the Practice tab only when the user adds it. */
function PlanCard({ input }: { input: Record<string, any> }) {
  const { toast } = useShell();
  const { state } = useWorkbench();
  const [added, setAdded] = useState(false);
  const days = (input.days ?? []) as { label: string; focus: string; items: { title: string; minutes: number }[] }[];
  const add = () => {
    const prev = savePlan(input as Parameters<typeof savePlan>[0]) as Plan | null;
    setAdded(true);
    toast('Added to Practice', { label: 'Undo', run: () => { restorePlan(prev); setAdded(false); } });
  };
  return (
    <section className="plancard" aria-label={`Proposed plan: ${input.title}`}>
      <h4 className="plancard__title">{input.title}</h4>
      <p className="plancard__goal">{input.goal} · about {input.minutesPerDay} min a day</p>
      <ul className="plancard__days">
        {days.map((d, i) => (
          <li key={i}>
            <strong>{d.label}</strong> · {d.focus}
            <span className="plancard__items"> ({d.items.map((it) => `${it.title} ${it.minutes}m`).join(', ')})</span>
          </li>
        ))}
      </ul>
      <span className="plancard__actions">
        <button className="btn btn--secondary btn--sm" disabled={added} onClick={add}>
          {added ? 'Added to Practice ✓' : 'Add to Practice'}
        </button>
        <button className="link" onClick={() => printHandout(planHandout(input as Parameters<typeof planHandout>[0], state.instrument, state.tuning))}>
          Print
        </button>
      </span>
    </section>
  );
}

/**
 * The frets the coach read (or the user typed), editable. The chord name is worked out
 * here by the theory engine, so correcting a misread fret re-names the chord instantly.
 */
function FretsCard({ initial, instrument, tuning }: { initial: (number | null)[]; instrument?: string; tuning?: string }) {
  const { state, dispatch } = useWorkbench();
  const { revealNeck } = useShell();
  const t = getTuning(instrument ?? state.instrument, instrument ? tuning ?? 'standard' : tuning ?? state.tuning);
  const [cells, setCells] = useState(() => initial.map((f) => (f === null ? 'x' : String(f))));
  const frets = cells.map((c) => (/^\d{1,2}$/.test(c) && Number(c) <= 24 ? Number(c) : /^x$/i.test(c) ? null : undefined));
  const valid = frets.length === t.strings.length && frets.every((f) => f !== undefined);
  const midis = valid ? (frets as (number | null)[]).flatMap((f, i) => (f === null ? [] : [t.strings[i] + f])) : [];
  const best = midis.length >= 2 ? identifyChord(midis.map((m) => mod12(m)), { bassPc: mod12(Math.min(...midis)), pref: state.accidentals })[0] : undefined;
  const notes = midis.map((m) => noteLabel(noteFromPc(mod12(m), state.accidentals)));
  return (
    <section className="frets" aria-label="Frets read, editable">
      <p className="frets__head">{best ? <>That reads as <strong>{best.chord.label}</strong></> : 'Check the frets'}</p>
      <div className="frets__row" role="group" aria-label="Fret on each string, lowest string first. x means muted.">
        {cells.map((c, i) => (
          <label key={i} className="frets__cell">
            <span className="sr-only">String {t.strings.length - i}</span>
            <input
              value={c}
              inputMode="numeric"
              maxLength={2}
              aria-invalid={frets[i] === undefined}
              onChange={(e) => setCells(cells.map((x, j) => (j === i ? e.target.value.trim() : x)))}
            />
          </label>
        ))}
      </div>
      {valid && notes.length > 0 && <p className="frets__notes">{notes.join(' · ')} · edit a fret if the reading is wrong</p>}
      {best && (
        <button
          className="btn btn--secondary btn--sm"
          onClick={() => {
            const c = parseChordSymbol(best.chord.symbol);
            if (!c) return;
            const id = (frets as (number | null)[]).map((f) => (f === null ? 'x' : f)).join('-');
            const known = findVoicings(c, t, { limit: 400, maxFret: 24 }).some((v) => v.id === id);
            dispatch({ type: 'set', patch: { view: 'chords', rootPc: pc(c.root), chordQuality: c.quality.id, voicingId: known ? id : null, range: null, caption: `Read as ${best.chord.label}`, coachNotes: known ? null : midis.map((m) => mod12(m)) } });
            revealNeck();
          }}
        >
          Show on fretboard
        </button>
      )}
    </section>
  );
}

function AskTool({ part, last }: { part: ToolPart; last: boolean }) {
  const answer = useContext(AnswerContext);
  const questions = useMemo(() => askQuestions(part.input), [part.input]);
  if (part.state === 'input-streaming') return <div className="receipt receipt--pending"><span className="receipt__dot" aria-hidden /><span>Writing a question…</span></div>;
  const output = part.state === 'output-available' ? (part.output as AskOutput | undefined) : undefined;
  return <AskCard questions={questions} output={output} interactive={last && part.state === 'input-available'} onAnswer={(out) => answer(part.toolCallId, out)} />;
}

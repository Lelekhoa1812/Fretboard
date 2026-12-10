'use client';

import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { parseChordSymbol } from '@/lib/theory/chords';
import { getTuning } from '@/lib/theory/instruments';
import { parseNote, pc } from '@/lib/theory/notes';
import { findVoicings } from '@/lib/theory/voicings';
import { computeDisplay } from '@/lib/display';
import { strum } from '@/lib/audio/synth';
import { coachSummary, getProgress, logEvent, savePlan } from '@/lib/progress/store';
import { ChordBox } from '../explore/Explorer';
import { IconCheck, IconMic, IconReset, IconSend, IconStop } from '../icons';
import { useWorkbench, type WorkbenchState, type Action } from '../state';
import { useDictation } from './useDictation';

const STORE_KEY = 'fretboard.coach.v1';

interface ToolPart {
  type: string;
  toolCallId: string;
  state: string;
  input?: Record<string, unknown>;
  output?: Record<string, any>;
  errorText?: string;
}

const isToolPart = (p: { type: string }): p is ToolPart => p.type.startsWith('tool-');

/** Applies a tool result to the workbench. Returns a one-line receipt. */
function applyTool(name: string, out: Record<string, any>, state: WorkbenchState, dispatch: (a: Action) => void): void {
  if (!out || out.error || !out.applied) return;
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
  } else if (name === 'save_practice_plan') {
    savePlan(out.plan);
  }
  void state;
}

function receipt(name: string, input: Record<string, any> | undefined, out: Record<string, any> | undefined): string | null {
  if (out?.error) return null;
  switch (name) {
    case 'show_on_fretboard': {
      const d = out?.display;
      if (!d) return 'Updating the fretboard';
      const what = d.kind === 'chord' ? parseChordSymbol(d.chord)?.label ?? d.chord : d.kind === 'scale' ? `${d.root} ${d.scale}` : (d.notes ?? []).join(' ');
      return `Put ${what} on the fretboard`;
    }
    case 'show_progression':
      return out ? `Loaded “${out.progression.title}” into the player` : 'Loading a progression';
    case 'set_instrument':
      return out ? `Switched to ${out.tuningName}` : 'Switching instrument';
    case 'save_practice_plan':
      return out ? `Saved “${out.plan.title}” to Practice` : 'Writing a practice plan';
    case 'lookup_chord':
      return `Checked ${(input?.symbols as string[] | undefined)?.join(', ') ?? 'chord'}`;
    case 'lookup_scale':
      return `Checked ${input?.root ?? ''} ${input?.scale ?? 'scale'}`;
    case 'key_harmony':
      return `Worked out the chords of ${input?.tonic ?? ''} ${input?.scale ?? 'major'}`;
    case 'identify_chord':
      return 'Named the chord';
    case 'chord_voicings':
      return `Found fingerings for ${input?.symbol ?? 'the chord'}`;
    default:
      return null;
  }
}

function useStarters(state: WorkbenchState) {
  return useMemo(() => {
    const d = computeDisplay(state);
    const name = d.symbol ?? d.title;
    if (state.view === 'chords')
      return [`Where does ${name} usually show up in songs?`, `Give me three colourful substitutes for ${name}`, `Write a ii–V–I that ends on ${name}`, 'Make me a 20-minute practice plan for this week'];
    if (state.view === 'scales' || state.view === 'keys')
      return [`Which chords sound best under ${d.title}?`, `Show me ${d.title} in one hand position`, `Write a progression in ${d.title} I can solo over`, 'Make me a 20-minute practice plan for this week'];
    return ['What chord am I holding?', 'Show me every C on the neck', 'Teach me the notes on the low E string', 'Make me a 20-minute practice plan for this week'];
  }, [state]);
}

export function CoachPanel({ heard, prefill }: { heard?: string; prefill?: { text: string; n: number } }) {
  const { state, dispatch } = useWorkbench();
  const stateRef = useRef(state);
  stateRef.current = state;
  const heardRef = useRef(heard);
  heardRef.current = heard;
  const applied = useRef(new Set<string>());
  const [input, setInput] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: '/api/coach',
        prepareSendMessagesRequest: ({ messages }) => {
          const s = stateRef.current;
          const d = computeDisplay(s);
          return {
            body: {
              messages: messages.slice(-24),
              workspace: {
                instrument: s.instrument,
                tuning: s.tuning,
                accidentals: s.accidentals,
                view: s.view,
                focus: d.focusText,
                progression: s.progression?.chords,
                heard: heardRef.current,
                practice: coachSummary(getProgress()),
              },
            },
          };
        },
      }),
    [],
  );

  const { messages, sendMessage, status, error, stop, setMessages, regenerate, clearError } = useChat({
    transport,
    experimental_throttle: 50,
  });

  // Restore the last conversation; its tool results were already applied.
  useEffect(() => {
    try {
      const saved: UIMessage[] = JSON.parse(localStorage.getItem(STORE_KEY) ?? '[]');
      for (const m of saved) for (const p of m.parts) if (isToolPart(p)) applied.current.add(p.toolCallId);
      if (saved.length) setMessages(saved);
    } catch {
      /* nothing saved */
    }
  }, [setMessages]);

  useEffect(() => {
    if (status === 'ready' || status === 'error') {
      try {
        localStorage.setItem(STORE_KEY, JSON.stringify(messages.slice(-30)));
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
      if (!isToolPart(p) || p.state !== 'output-available' || applied.current.has(p.toolCallId)) continue;
      applied.current.add(p.toolCallId);
      applyTool(p.type.slice(5), p.output ?? {}, stateRef.current, dispatch);
    }
  }, [messages, dispatch]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length, status]);

  const busy = status === 'submitted' || status === 'streaming';
  const send = useCallback(
    (text: string) => {
      const t = text.trim();
      if (!t || busy) return;
      clearError();
      sendMessage({ text: t });
      logEvent({ type: 'coach', chars: t.length });
      setInput('');
    },
    [busy, sendMessage, clearError],
  );

  const dictation = useDictation({
    onText: (t) => setInput(t),
    onFinal: (t) => send(t),
  });

  const starters = useStarters(state);

  useEffect(() => {
    if (!prefill) return;
    setInput(prefill.text);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [prefill]);

  return (
    <section className="coach" aria-label="Coach">
      <div className="panel-head">
        <h2 className="panel-title">Coach</h2>
        {messages.length > 0 && (
          <button
            className="btn btn--ghost btn--sm"
            onClick={() => {
              stop();
              setMessages([]);
              applied.current.clear();
              localStorage.removeItem(STORE_KEY);
            }}
          >
            <IconReset width={16} height={16} /> New conversation
          </button>
        )}
      </div>

      <div className="coach__log" ref={listRef} aria-live="polite" aria-busy={busy}>
        {messages.length === 0 ? (
          <div className="coach__empty">
            <p className="coach__intro">
              Ask about anything on the neck. The coach can see what you have open, explain it, and put chords, scales and progressions on the fretboard for you.
            </p>
            <ul className="starters">
              {starters.map((s) => (
                <li key={s}>
                  <button className="starter" onClick={() => send(s)}>
                    {s}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          messages.map((m) => <Message key={m.id} message={m} />)
        )}
        {status === 'submitted' && <p className="coach__thinking">Thinking…</p>}
        {error && (
          <div className="coach__error" role="alert">
            <p>{friendlyError(error)}</p>
            <button className="btn btn--secondary btn--sm" onClick={() => regenerate()}>
              Try again
            </button>
          </div>
        )}
      </div>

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
          maxLength={4000}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send(input);
            }
          }}
        />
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
        {busy ? (
          <button type="button" className="icon-btn icon-btn--primary" aria-label="Stop the answer" onClick={() => stop()}>
            <IconStop />
          </button>
        ) : (
          <button type="submit" className="icon-btn icon-btn--primary" aria-label="Send" disabled={!input.trim()}>
            <IconSend />
          </button>
        )}
      </form>
      {dictation.error && <p className="composer__note" role="status">{dictation.error}</p>}
    </section>
  );
}

function friendlyError(err: Error): string {
  const msg = err.message || '';
  if (/429|Too many/i.test(msg)) return 'You are sending messages quickly. Wait a minute, then try again.';
  if (/not configured/i.test(msg)) return 'The coach is not configured on this server yet.';
  try {
    const j = JSON.parse(msg);
    if (j.error) return j.error;
  } catch {
    /* plain text */
  }
  return msg.length < 200 && msg ? msg : 'The coach could not answer just now. Try again.';
}

function Message({ message }: { message: UIMessage }) {
  if (message.role === 'user') {
    const text = message.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
    return (
      <div className="msg msg--user">
        <p>{text}</p>
      </div>
    );
  }
  return (
    <div className="msg msg--coach">
      {message.parts.map((p, i) => {
        if (p.type === 'text') {
          return p.text ? (
            <div key={i} className="prose">
              <ReactMarkdown>{p.text}</ReactMarkdown>
            </div>
          ) : null;
        }
        if (isToolPart(p)) return <ToolView key={p.toolCallId} part={p} />;
        return null;
      })}
      {message.metadata && typeof message.metadata === 'object' && 'model' in (message.metadata as object) ? (
        <p className="msg__meta">Answered by {String((message.metadata as { model: string }).model)}</p>
      ) : null}
    </div>
  );
}

function ToolView({ part }: { part: ToolPart }) {
  const name = part.type.slice(5);
  const { state, dispatch } = useWorkbench();
  const done = part.state === 'output-available';
  if (name === 'show_chord_options' && done && part.output?.options) {
    return <ChordOptions options={part.output.options} />;
  }
  const text = receipt(name, part.input, part.output);
  if (part.state === 'output-error' || part.output?.error) return null;
  if (!text) return null;
  const reapply = done && ['show_on_fretboard', 'show_progression', 'set_instrument'].includes(name);
  return (
    <div className={`receipt ${done ? '' : 'receipt--pending'}`}>
      {done ? <IconCheck width={16} height={16} /> : <span className="receipt__dot" aria-hidden />}
      <span>{done ? text : `${text}…`}</span>
      {reapply && (
        <button className="link" onClick={() => applyTool(name, part.output!, state, dispatch)}>
          Show again
        </button>
      )}
    </div>
  );
}

function ChordOptions({ options }: { options: { symbol: string; why: string; voicingId?: string }[] }) {
  const { state, dispatch } = useWorkbench();
  const tuning = getTuning(state.instrument, state.tuning);
  return (
    <ul className="options">
      {options.map((o) => {
        const c = parseChordSymbol(o.symbol);
        if (!c) return null;
        const v = findVoicings(c, tuning, { limit: 10 }).find((x) => x.id === o.voicingId) ?? findVoicings(c, tuning, { limit: 1 })[0];
        return (
          <li key={o.symbol}>
            <button
              className="option"
              onClick={() => {
                dispatch({ type: 'set', patch: { view: 'chords', rootPc: pc(c.root), chordQuality: c.quality.id, voicingId: v?.id ?? null, range: null, caption: o.why, coachNotes: null } });
                if (v) strum(v.notes.map((n) => n.midi));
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

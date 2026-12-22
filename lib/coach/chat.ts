import type { UIMessage } from 'ai';

/** The server takes 96,000 characters; this leaves room for the workspace that travels with the messages. */
const MAX_REQUEST_CHARS = 84_000;

/** Drops the oldest turns until the request fits, always starting on a question. The newest message is never dropped. */
export function fitRequest(messages: UIMessage[], max = MAX_REQUEST_CHARS): UIMessage[] {
  // A photo has its own allowance on the server, so it does not push the conversation out.
  const size = (m: UIMessage) => JSON.stringify({ ...m, parts: m.parts.filter((p) => p.type !== 'file') }).length + 1;
  let total = messages.reduce((n, m) => n + size(m), 0);
  let i = 0;
  while (i < messages.length - 1 && (total > max || (i > 0 && messages[i].role !== 'user'))) total -= size(messages[i++]);
  return messages.slice(i);
}

/** Where to scroll while an answer grows: its end, but never past its first line. Null when already far enough. */
export function followTop(v: { scrollTop: number; scrollHeight: number; clientHeight: number; answerTop: number | null }): number | null {
  const end = v.scrollHeight - v.clientHeight;
  const top = Math.max(0, v.answerTop === null ? end : Math.min(end, v.answerTop - 8));
  return top > v.scrollTop + 1 ? top : null;
}

/** What a failed request leaves the learner to do. */
export function nextStepFor(status: number): 'retry' | 'edit' | 'new' {
  return status === 400 ? 'edit' : status === 413 ? 'new' : 'retry';
}

/** Whether nothing on screen shows the coach at work: no words being written and no step running. */
export function stillThinking(last: UIMessage | undefined): boolean {
  if (last?.role !== 'assistant') return true;
  const p = last.parts[last.parts.length - 1] as { type: string; text?: string; state?: string } | undefined;
  if (!p) return true;
  if (p.type === 'text') return !p.text;
  if (p.type.startsWith('tool-')) return !!p.state?.startsWith('output-');
  return true;
}

/** What browsers say when a request never got through; none of it means anything to a learner. */
const NETWORK = /failed to fetch|load failed|networkerror|network error|network connection was lost|err_/i;

export function friendlyError(err: Error, status: number, online = true): string {
  const msg = err.message || '';
  if (status === 429) return 'You are sending messages quickly. Wait a minute, then try again.';
  if (!online) return 'You are offline, so the coach did not get your message. It is kept here; try again once you are connected.';
  if (status === 0 || NETWORK.test(msg)) return 'The coach could not be reached. Your message is kept here; check your connection, then try again.';
  try {
    const j = JSON.parse(msg);
    if (typeof j.error === 'string') return j.error;
  } catch {
    /* plain text */
  }
  return msg && msg.length < 200 && !/^\s*</.test(msg) ? msg : 'The coach could not answer just now. Try again.';
}

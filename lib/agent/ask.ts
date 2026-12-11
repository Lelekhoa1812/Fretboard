import type { UIMessage } from 'ai';

/**
 * Send again once the user answers a question card: the latest step of the
 * latest answer holds an ask_user call that now has its result. Only that
 * step counts, so the reply that follows does not trigger another send.
 */
export function answeredQuestion({ messages }: { messages: UIMessage[] }): boolean {
  const m = messages[messages.length - 1];
  if (!m || m.role !== 'assistant') return false;
  const start = m.parts.reduce((at, p, i) => (p.type === 'step-start' ? i : at), -1);
  const step = m.parts.slice(start + 1);
  return step.some((p) => p.type === 'tool-ask_user' && (p as { state?: string }).state === 'output-available');
}

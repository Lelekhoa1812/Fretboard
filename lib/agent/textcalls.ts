import type { LanguageModelV4StreamPart } from '@ai-sdk/provider';

const OPEN = '<tool_call>';
const CLOSE = '</tool_call>';

/** Reads `name<arg_key>k</arg_key><arg_value>v</arg_value>…` into a tool name and JSON input. */
export function parseTextCall(body: string): { toolName: string; input: string } | null {
  const toolName = body.split('<arg_key>')[0].trim();
  if (!/^[a-z_][a-z0-9_]*$/i.test(toolName)) return null;
  const args: Record<string, unknown> = {};
  for (const m of body.matchAll(/<arg_key>([\s\S]*?)<\/arg_key>\s*<arg_value>([\s\S]*?)(?:<\/arg_value>|$)/g)) {
    const key = m[1].trim();
    const raw = m[2].trim();
    let value: unknown = raw;
    // Arrays, objects, numbers and booleans arrive as JSON text; anything else is a plain string.
    if (/^[[{]/.test(raw) || /^-?\d+(\.\d+)?$/.test(raw) || raw === 'true' || raw === 'false') {
      try {
        value = JSON.parse(raw);
      } catch {
        value = raw;
      }
    }
    args[key] = value;
  }
  return { toolName, input: JSON.stringify(args) };
}

/**
 * Some upstream models (GLM-style chat templates) sometimes write a tool call
 * into the reply text instead of the tool-call channel. The learner then sees
 * markup and no card. This turns such text back into a real tool call for a
 * tool the coach has, and drops it otherwise; ordinary text passes through.
 */
export function recoverTextToolCalls(toolNames: Set<string>): TransformStream<LanguageModelV4StreamPart, LanguageModelV4StreamPart> {
  let hold = ''; // text not yet sent: a possible start of <tool_call>
  let call: string | null = null; // inside <tool_call>…
  let textId = 'recovered';
  let recovered = 0;

  const emitCall = (body: string, controller: TransformStreamDefaultController<LanguageModelV4StreamPart>) => {
    const parsed = parseTextCall(body);
    if (!parsed || !toolNames.has(parsed.toolName)) return;
    recovered++;
    controller.enqueue({ type: 'tool-call', toolCallId: `text-call-${Date.now().toString(36)}-${recovered}`, toolName: parsed.toolName, input: parsed.input });
  };

  const feed = (text: string, controller: TransformStreamDefaultController<LanguageModelV4StreamPart>) => {
    let s = hold + text;
    hold = '';
    for (;;) {
      if (call !== null) {
        const end = s.indexOf(CLOSE);
        if (end < 0) {
          call += s;
          return;
        }
        emitCall(call + s.slice(0, end), controller);
        call = null;
        s = s.slice(end + CLOSE.length);
        continue;
      }
      const start = s.indexOf(OPEN);
      if (start >= 0) {
        if (start > 0) controller.enqueue({ type: 'text-delta', id: textId, delta: s.slice(0, start) });
        call = '';
        s = s.slice(start + OPEN.length);
        continue;
      }
      // Keep back a tail that could be the start of <tool_call>, until the next delta decides.
      let keep = 0;
      for (let k = Math.min(OPEN.length - 1, s.length); k > 0; k--)
        if (OPEN.startsWith(s.slice(-k))) {
          keep = k;
          break;
        }
      const out = s.slice(0, s.length - keep);
      hold = s.slice(s.length - keep);
      if (out) controller.enqueue({ type: 'text-delta', id: textId, delta: out });
      return;
    }
  };

  const flush = (controller: TransformStreamDefaultController<LanguageModelV4StreamPart>) => {
    if (call !== null) emitCall(call, controller);
    else if (hold) controller.enqueue({ type: 'text-delta', id: textId, delta: hold });
    call = null;
    hold = '';
  };

  return new TransformStream({
    transform(part, controller) {
      if (part.type === 'text-delta') {
        textId = part.id;
        feed(part.delta, controller);
        return;
      }
      if (part.type === 'text-end') {
        // A call cut off at the end of the text is still the model's call.
        if (call !== null) {
          const pending = call;
          call = null;
          controller.enqueue(part);
          emitCall(pending, controller);
          return;
        }
        if (hold) controller.enqueue({ type: 'text-delta', id: part.id, delta: hold });
        hold = '';
        controller.enqueue(part);
        return;
      }
      if (part.type === 'finish') {
        flush(controller);
        controller.enqueue(recovered && part.finishReason.unified === 'stop' ? { ...part, finishReason: { ...part.finishReason, unified: 'tool-calls' } } : part);
        return;
      }
      controller.enqueue(part);
    },
    flush,
  });
}

/**
 * Some fallback models occasionally write their tool-call syntax into the reply
 * (<arg_key>kind</arg_key><arg_value>…</arg_value>, <tool_call>…). It means
 * nothing to the learner, so it is removed before the text is shown or read aloud.
 */
export function withoutToolMarkup(text: string): string {
  if (!/<\/?(a|ar|arg|arg_|arg_k|arg_ke|arg_key|arg_v|arg_va|arg_val|arg_valu|arg_value|t|tool_call)(>|$)/m.test(text)) return text;
  return text
    .replace(/<tool_call>[\s\S]*?(<\/tool_call>|$)/g, '')
    .replace(/<arg_key>[\s\S]*?<\/arg_key>\s*<arg_value>[\s\S]*?(<\/arg_value>|$)/g, '')
    .replace(/<\/?(arg_key|arg_value|tool_call)>/g, '')
    .replace(/<(a(r(g(_(k(ey?)?|v(a(l(ue?)?)?)?)?)?)?)?)?$/, '') // a tag still streaming in
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export interface WrittenChip {
  label: string;
  message: string;
}

/**
 * Some models write the follow-up chips as JSON in the reply ({"options": [{label, message}]})
 * instead of calling offer_followups. The learner should see chips, not code: the block is cut
 * from the text (also while it is still streaming in) and its options returned as chips.
 */
export function writtenChips(text: string): { text: string; chips: WrittenChip[] } {
  const yaml = yamlChips(text);
  if (yaml) return yaml;
  if (!/"options"\s*:/.test(text)) return { text, chips: [] };
  const whole = /(?:```(?:json)?\s*)?\{\s*"options"\s*:\s*(\[[\s\S]*?\])\s*\}(?:\s*```)?/;
  const m = whole.exec(text);
  if (m) {
    let chips: WrittenChip[] = [];
    try {
      const raw = JSON.parse(m[1]) as Array<{ label?: unknown; message?: unknown }>;
      chips = raw
        .filter((o) => o && typeof o.label === 'string' && typeof o.message === 'string')
        .slice(0, 3)
        .map((o) => ({ label: String(o.label).slice(0, 48), message: String(o.message).slice(0, 200) }));
    } catch {
      /* not JSON after all: still not prose, so it is cut */
    }
    return { text: (text.slice(0, m.index) + text.slice(m.index + m[0].length)).trim(), chips };
  }
  // Still arriving: hide the unfinished block.
  const partial = /(?:```(?:json)?\s*)?\{\s*"options"\s*:[\s\S]*$/.exec(text);
  return partial ? { text: text.slice(0, partial.index).trim(), chips: [] } : { text, chips: [] };
}

/**
 * The same chips written as a YAML list ("options:" then "- label: …" and "message: …" lines). Only a block that
 * really is that list is cut: a line "options:" followed by anything else stays prose.
 */
function yamlChips(text: string): { text: string; chips: WrittenChip[] } | null {
  const head = /(^|\n)[ \t]*options:[ \t]*(\n|$)/.exec(text);
  if (!head) return null;
  const from = head.index + head[1].length;
  const rest = text.slice(head.index + head[0].length);
  const unquote = (v: string) => v.trim().replace(/^(["'])([\s\S]*)\1$/, '$2');
  const chips: WrittenChip[] = [];
  let label: string | null = null;
  let consumed = 0;
  let sawItem = false;
  for (const line of rest.split('\n')) {
    const item = /^[ \t]*-[ \t]*label:[ \t]*(.*)$/.exec(line);
    const msg = /^[ \t]*(?:-[ \t]*)?message:[ \t]*(.*)$/.exec(line);
    if (item) { label = unquote(item[1]); sawItem = true; }
    else if (msg && label !== null) { chips.push({ label: label.slice(0, 48), message: unquote(msg[1]).slice(0, 200) }); label = null; }
    else if (line.trim() !== '') break;
    consumed += line.length + 1;
  }
  // Nothing after "options:" yet (still streaming): hide the bare heading too.
  if (!sawItem && rest.trim() !== '') return null;
  return { text: text.slice(0, from).trim(), chips: chips.slice(0, 3) };
}

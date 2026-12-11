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

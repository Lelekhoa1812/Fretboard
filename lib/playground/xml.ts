/**
 * The little of XML that sheet music files use: elements, attributes and text. Document types are
 * skipped, so a file cannot define entities of its own and grow without end when read.
 */

export interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (whole, e: string) => {
    if (e[0] !== '#') return ENTITY[e] ?? whole;
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });

const MAX_DEPTH = 64;

/** The document's root element, or null when it is not well enough formed to read. */
export function parseXml(source: string): XmlNode | null {
  const root: XmlNode = { name: '', attrs: {}, children: [], text: '' };
  const stack = [root];
  // Comments, CDATA, declarations (a document type may hold a bracketed subset), tags and text.
  const token = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!(?:[^<>[]|\[[^\]]*\])*>|<(\/?)([^\s/<>]+)((?:\s+[^\s=/<>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)|</g;
  for (let m = token.exec(source); m; m = token.exec(source)) {
    const [whole, cdata, closing, name, attrs, empty, text] = m;
    const top = stack[stack.length - 1];
    if (cdata !== undefined) top.text += cdata;
    else if (text !== undefined) top.text += decode(text);
    else if (name) {
      if (closing) {
        if (stack.length < 2 || top.name !== name) return null;
        stack.pop();
      } else {
        const node: XmlNode = { name, attrs: {}, children: [], text: '' };
        for (const a of attrs.matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) node.attrs[a[1]] = decode(a[2] ?? a[3]);
        top.children.push(node);
        if (!empty) {
          if (stack.length > MAX_DEPTH) return null;
          stack.push(node);
        }
      }
    } else if (whole === '<') return null;
  }
  return stack.length === 1 ? root.children[0] ?? null : null;
}

export const child = (n: XmlNode | undefined, name: string) => n?.children.find((c) => c.name === name);
export const children = (n: XmlNode | undefined, name: string) => n?.children.filter((c) => c.name === name) ?? [];
/** The trimmed text at a path of child names, or '' when it is not there. */
export const textAt = (n: XmlNode | undefined, ...path: string[]) => path.reduce(child, n)?.text.trim() ?? '';

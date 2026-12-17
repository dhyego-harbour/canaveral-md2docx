// Token-level YAML pieces shared by the front matter reader: quoted scalars, node properties and flow
// collections. Every function throws when the text is not valid YAML, so the caller can fall back to Markdown.
export const ANCHOR = /^&[^\s,[\]{}]+/;
export const ALIAS = /^\*[^\s,[\]{}]+/;
const TAG = /^!(?:<[^>\s]*>|[^\s,[\]{}]*)/;
const FLOW_INDICATORS = ',[]{}';
const ESCAPES = '0abt\tnvfre "/\\N_LP\n';
const HEX_ESCAPES: Record<string, number> = { x: 2, u: 4, U: 8 };

export function fail(): never {
  throw new Error('not valid YAML');
}

function isSpace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n';
}

// Whether `ch` ends a plain scalar's `:` indicator: whitespace, a flow indicator or the end of the text.
function endsIndicator(ch: string | undefined): boolean {
  return ch === undefined || isSpace(ch) || FLOW_INDICATORS.includes(ch);
}

// Returns the index just past the closing quote that matches the opening one at `start`.
export function quotedEnd(s: string, start: number): number {
  const quote = s[start];
  for (let i = start + 1; i < s.length; i++) {
    const ch = s[i];
    if (quote === '"' && ch === '\\') {
      const next = s[i + 1];
      if (next === undefined || !ESCAPES.includes(next)) return fail();
      const digits = HEX_ESCAPES[next];
      if (digits !== undefined && !new RegExp(`^[0-9a-fA-F]{${digits}}`).test(s.slice(i + 2))) return fail();
      i++;
    } else if (ch === quote) {
      if (quote === "'" && s[i + 1] === "'") i++;
      else return i + 1;
    }
  }
  return fail();
}

// The text a quoted or plain key stands for, enough to spot duplicate keys.
export function keyText(source: string): string {
  if (source.startsWith('"')) return source.slice(1, -1);
  if (source.startsWith("'")) return source.slice(1, -1).replaceAll("''", "'");
  return source.trim();
}

// Skips whitespace, line breaks and comments.
export function skip(s: string, start: number): number {
  let i = start;
  while (i < s.length) {
    if (isSpace(s[i])) i++;
    else if (s[i] === '#' && (i === 0 || isSpace(s[i - 1]))) {
      while (i < s.length && s[i] !== '\n') i++;
    } else break;
  }
  return i;
}

// Reads an optional anchor and tag; returns the anchor name and the index of the node that follows.
export function props(s: string, start: number): { anchor: string | null; end: number } {
  let anchor: string | null = null;
  let tagged = false;
  let i = skip(s, start);
  for (;;) {
    const rest = s.slice(i);
    const a = ANCHOR.exec(rest);
    const t = TAG.exec(rest);
    if (a !== null) {
      if (anchor !== null) return fail();
      anchor = a[0].slice(1);
      i += a[0].length;
    } else if (t !== null) {
      if (tagged) return fail();
      tagged = true;
      i += t[0].length;
    } else return { anchor, end: i };
    if (i < s.length && !isSpace(s[i])) return fail();
    i = skip(s, i);
  }
}

export function checkPlainStart(text: string): void {
  const ch = text[0];
  if (ch === undefined) return fail();
  if ('-?:'.includes(ch)) {
    if (text[1] === undefined || isSpace(text[1])) fail();
  } else if (",[]{}#&*!|>'\"%@`".includes(ch)) fail();
}

// A plain scalar inside a flow collection; returns the index just past its last character.
function flowPlain(s: string, start: number): number {
  checkPlainStart(s.slice(start, start + 2));
  let i = start;
  while (i < s.length) {
    const ch = s[i] ?? '';
    if (',[]{}'.includes(ch)) break;
    if (ch === ':' && endsIndicator(s[i + 1])) break;
    if (ch === '#' && isSpace(s[i - 1])) break;
    i++;
  }
  while (isSpace(s[i - 1])) i--;
  return i;
}

type FlowNode = { end: number; key: string | null };

function flowNode(s: string, start: number, anchors: Set<string>, allowEmpty: boolean): FlowNode {
  const p = props(s, start);
  const i = p.end;
  const ch = s[i];
  let node: FlowNode;
  if (ch === undefined || ',]}'.includes(ch) || (ch === ':' && endsIndicator(s[i + 1]))) {
    if (!allowEmpty && i === skip(s, start)) return fail();
    node = { end: i, key: null };
  } else if (ch === '[') node = { end: flowSeq(s, i, anchors), key: null };
  else if (ch === '{') node = { end: flowMap(s, i, anchors), key: null };
  else if (ch === '"' || ch === "'") {
    const end = quotedEnd(s, i);
    node = { end, key: keyText(s.slice(i, end)) };
  } else if (ch === '*') {
    const m = ALIAS.exec(s.slice(i));
    if (m === null || !anchors.has(m[0].slice(1)) || p.anchor !== null) return fail();
    node = { end: i + m[0].length, key: m[0] };
  } else {
    const end = flowPlain(s, i);
    node = { end, key: keyText(s.slice(i, end)) };
  }
  if (p.anchor !== null) anchors.add(p.anchor);
  return node;
}

// Reads the optional `: value` of a flow entry; returns the index after it.
function flowValue(s: string, start: number, anchors: Set<string>): number {
  const i = skip(s, start);
  if (s[i] !== ':') return start;
  return flowNode(s, i + 1, anchors, true).end;
}

function flowSeq(s: string, start: number, anchors: Set<string>): number {
  let i = start + 1;
  for (;;) {
    i = skip(s, i);
    if (s[i] === ']') return i + 1;
    i = flowValue(s, flowNode(s, i, anchors, false).end, anchors);
    i = skip(s, i);
    if (s[i] === ',') i++;
    else if (s[i] !== ']') return fail();
  }
}

function flowMap(s: string, start: number, anchors: Set<string>): number {
  const keys = new Set<string>();
  let i = start + 1;
  for (;;) {
    i = skip(s, i);
    if (s[i] === '}') return i + 1;
    if (s[i] === '?' && isSpace(s[i + 1])) i++;
    const key = flowNode(s, i, anchors, true);
    if (key.key !== null) {
      if (keys.has(key.key)) return fail();
      keys.add(key.key);
    }
    i = skip(s, flowValue(s, key.end, anchors));
    if (s[i] === ',') i++;
    else if (s[i] !== '}') return fail();
  }
}

// Returns the index just past the flow collection that opens at `start`.
export function flowEnd(s: string, start: number, anchors: Set<string>): number {
  return s[start] === '[' ? flowSeq(s, start, anchors) : flowMap(s, start, anchors);
}

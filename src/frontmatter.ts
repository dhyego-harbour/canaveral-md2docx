// Decides whether the block between two leading `---` lines is YAML front matter. It checks a strict subset
// of YAML (block and flow mappings and sequences, quoted and plain scalars, block scalars, anchors and tags)
// and accepts the block only when the whole of it is valid and its root is a mapping.

const BLANK = /^[ \t]*(?:#.*)?$/;
const KEY_COLON = /:(?:[ \t]|$)/;
const EXPLICIT_KEY = /^\?(?:[ \t]|$)/;
const SEQUENCE_ITEM = /^-(?:[ \t]|$)/;
const BLOCK_SCALAR = /^[|>](?:[+-]?\d?|\d[+-])[ \t]*(?:#.*)?$/;

const indentOf = (line: string): number => line.length - line.trimStart().length;
const isBlank = (line: string | undefined): boolean => BLANK.test(line ?? '');
const stripComment = (s: string): string => s.replace(/(?:^|[ \t])#.*$/, '').trimEnd();

function skipBlank(lines: string[], pos: number): number {
  while (pos < lines.length && isBlank(lines[pos])) pos++;
  return pos;
}

// Flow collections. Each parser returns the index after what it read, or -1.
function skipSpace(t: string, i: number): number {
  while (i < t.length) {
    const c = t[i];
    if (c === ' ' || c === '\t' || c === '\n') i++;
    else if (c === '#' && (i === 0 || /\s/.test(t[i - 1] ?? ''))) while (i < t.length && t[i] !== '\n') i++;
    else break;
  }
  return i;
}

// The width of the escape sequence at `t[j]` (a backslash) in a double-quoted scalar, or -1 when it is invalid.
function escapeLength(t: string, j: number): number {
  const c = t[j + 1] ?? '';
  const digits = ({ x: 2, u: 4, U: 8 } as Record<string, number>)[c];
  if (digits !== undefined) return new RegExp(`^[0-9a-fA-F]{${digits}}`).test(t.slice(j + 2, j + 2 + digits)) ? digits + 2 : -1;
  return c !== '' && '0abt\tnvfre "/\\N_LP\n'.includes(c) ? 2 : -1;
}

function quoted(t: string, i: number): number {
  const q = t[i];
  for (let j = i + 1; j < t.length; j++) {
    if (q === '"' && t[j] === '\\') {
      const width = escapeLength(t, j);
      if (width < 0) return -1;
      j += width - 1;
    } else if (t[j] === q) {
      if (q === "'" && t[j + 1] === "'") j++;
      else return j + 1;
    }
  }
  return -1;
}

function flowPlain(t: string, i: number): number {
  if (/[,[\]{}#|>%@`]/.test(t[i] ?? ',')) return -1;
  let j = i;
  while (j < t.length) {
    const c = t[j] ?? '';
    if (',[]{}'.includes(c)) break;
    if (c === ':' && /^(?:[ \t\n,[\]{}]|$)/.test(t.slice(j + 1, j + 2))) break;
    if (c === '#' && /\s/.test(t[j - 1] ?? '')) break;
    if (c === '\n') {
      const next = skipSpace(t, j);
      if (next >= t.length || /[,[\]{}:]/.test(t[next] ?? '')) break;
    }
    j++;
  }
  const end = i + t.slice(i, j).trimEnd().length;
  return end > i ? end : -1;
}

function flowEntry(t: string, i: number): number {
  const key = flowNode(t, i);
  if (key < 0) return -1;
  const colon = skipSpace(t, key);
  if (t[colon] !== ':') return key;
  const jsonLike = /["'[{]/.test(t[skipSpace(t, i)] ?? '');
  if (!jsonLike && !/^(?:[ \t\n,[\]{}]|$)/.test(t.slice(colon + 1, colon + 2))) return key;
  const value = skipSpace(t, colon + 1);
  if (value >= t.length || ',]}'.includes(t[value] ?? '')) return value;
  return flowNode(t, value);
}

function flowNode(t: string, start: number): number {
  let i = skipSpace(t, start);
  const c = t[i];
  if (c === '"' || c === "'") return quoted(t, i);
  if (c !== '[' && c !== '{') return flowPlain(t, i);
  const close = c === '[' ? ']' : '}';
  i++;
  for (;;) {
    i = skipSpace(t, i);
    if (t[i] === close) return i + 1;
    i = flowEntry(t, i);
    if (i < 0) return -1;
    i = skipSpace(t, i);
    if (t[i] === close) return i + 1;
    if (t[i] !== ',') return -1;
    i++;
  }
}

// Block collections. Each parser returns the next line to read, or -1.
function keyEnd(s: string): number {
  const c = s[0] ?? '';
  if (c === '"' || c === "'") {
    const e = quoted(s, 0);
    const after = s.slice(e).trimStart();
    return e < 0 || !/^:(?:[ \t]|$)/.test(after) ? -1 : s.length - after.length + 1;
  }
  if (/[,[\]{}#|>%@`]/.test(c) || /^[-?:](?:[ \t]|$)/.test(s)) return -1;
  const m = KEY_COLON.exec(s);
  if (m === null || /[ \t]#/.test(s.slice(0, m.index))) return -1;
  return m.index + 1;
}

function emptyValue(lines: string[], pos: number, parent: number, inMapping: boolean): number {
  const q = skipBlank(lines, pos + 1);
  const line = lines[q];
  if (line === undefined) return pos + 1;
  const indent = indentOf(line);
  if (indent > parent) return block(lines, q, indent);
  if (inMapping && indent === parent && SEQUENCE_ITEM.test(line.slice(indent))) return sequence(lines, q, indent);
  return pos + 1;
}

function blockScalar(lines: string[], pos: number, parent: number): number {
  let next = pos + 1;
  while (next < lines.length && (lines[next]?.trim() === '' || indentOf(lines[next] ?? '') > parent)) next++;
  return next;
}

function plainScalar(lines: string[], pos: number, text: string, parent: number): number {
  if (/^[,\]}%@`]/.test(text) || /^[-?:](?:[ \t]|$)/.test(text) || KEY_COLON.test(stripComment(text))) return -1;
  let next = pos + 1;
  for (let q = pos + 1; q < lines.length; q++) {
    const line = lines[q] ?? '';
    if (isBlank(line)) continue;
    if (indentOf(line) <= parent || KEY_COLON.test(stripComment(line))) break;
    next = q + 1;
  }
  return next;
}

// The value written after `key:` or `- ` on line `pos`; `parent` is the indent of that key or dash.
function inlineValue(lines: string[], pos: number, text: string, parent: number, inMapping: boolean): number {
  let rest = text.trim();
  while (/^(?:&\S+|!\S*)(?:[ \t]+|$)/.test(rest)) rest = rest.replace(/^\S+[ \t]*/, '');
  if (rest === '' || rest.startsWith('#')) return emptyValue(lines, pos, parent, inMapping);
  if (/^[|>]/.test(rest)) return BLOCK_SCALAR.test(rest) ? blockScalar(lines, pos, parent) : -1;
  const c = rest[0] ?? '';
  if (!'"\'[{'.includes(c)) return plainScalar(lines, pos, rest, parent);
  const t = `${rest}\n${lines.slice(pos + 1).join('\n')}`;
  const end = c === '"' || c === "'" ? quoted(t, 0) : flowNode(t, 0);
  if (end < 0) return -1;
  const tail = t.slice(end).split('\n', 1)[0] ?? '';
  if (tail !== '' && !(/^[ \t]/.test(tail) && isBlank(tail))) return -1;
  return pos + 1 + (t.slice(0, end).match(/\n/g)?.length ?? 0);
}

function block(lines: string[], pos: number, indent: number): number {
  const s = (lines[pos] ?? '').slice(indent);
  if (SEQUENCE_ITEM.test(s)) return sequence(lines, pos, indent);
  if (keyEnd(s) >= 0 || EXPLICIT_KEY.test(s)) return mapping(lines, pos, indent);
  return inlineValue(lines, pos, s, indent - 1, false);
}

// A `? key` entry, optionally followed by a `: value` line at the same indent.
function explicitEntry(lines: string[], pos: number, s: string, indent: number): number {
  const end = inlineValue(lines, pos, s.slice(1), indent, true);
  if (end < 0) return -1;
  const q = skipBlank(lines, end);
  const line = lines[q];
  if (line === undefined || indentOf(line) !== indent || !/^:(?:[ \t]|$)/.test(line.slice(indent))) return end;
  return inlineValue(lines, q, line.slice(indent + 1), indent, true);
}

function mapping(lines: string[], start: number, indent: number): number {
  let pos = start;
  const keys = new Set<string>();
  for (;;) {
    pos = skipBlank(lines, pos);
    const line = lines[pos];
    if (line === undefined || indentOf(line) < indent) break;
    if (indentOf(line) > indent) return -1;
    const s = line.slice(indent);
    const explicit = EXPLICIT_KEY.test(s);
    const k = explicit ? 1 : keyEnd(s);
    if (k < 0) return -1;
    // Quotes are dropped from the key so `a` and `"a"` count as the same key.
    const key = (explicit ? s.slice(1) : s.slice(0, k - 1)).trim().replace(/^(["'])(.*)\1$/, '$2');
    // A repeated key is invalid YAML. An explicit key's node can span lines, so only its first line is compared.
    if (keys.has(key)) return -1;
    keys.add(key);
    pos = explicit ? explicitEntry(lines, pos, s, indent) : inlineValue(lines, pos, s.slice(k), indent, true);
    if (pos < 0) return -1;
  }
  return keys.size > 0 ? pos : -1;
}

function sequence(lines: string[], start: number, indent: number): number {
  let pos = start;
  for (;;) {
    pos = skipBlank(lines, pos);
    const line = lines[pos];
    if (line === undefined || indentOf(line) < indent) return pos;
    if (indentOf(line) > indent) return -1;
    const s = line.slice(indent);
    if (!SEQUENCE_ITEM.test(s)) return pos;
    const item = s.slice(1).trimStart();
    if (SEQUENCE_ITEM.test(item) || keyEnd(item) >= 0) {
      // Re-read the item as a block of its own, indented to where its text starts.
      const column = indent + (s.length - item.length);
      lines[pos] = ' '.repeat(column) + item;
      pos = block(lines, pos, column);
    } else {
      pos = inlineValue(lines, pos, item, indent, false);
    }
    if (pos < 0) return -1;
  }
}

function isYamlMapping(body: string[]): boolean {
  const lines = [...body];
  const first = skipBlank(lines, 0);
  const firstLine = lines[first];
  if (firstLine === undefined || /^[ \t]*\t/.test(firstLine)) return false;
  if (firstLine.trimStart().startsWith('{')) {
    const t = [firstLine.trimStart(), ...lines.slice(first + 1)].join('\n');
    const end = flowNode(t, 0);
    return end >= 0 && skipSpace(t, end) >= t.length;
  }
  const end = mapping(lines, first, indentOf(firstLine));
  return end >= 0 && skipBlank(lines, end) >= lines.length;
}

// Returns the index of the closing delimiter of leading front matter, or -1 when there is none.
export function frontMatterEnd(raw: string[]): number {
  if (raw[0]?.trimEnd() !== '---') return -1;
  for (let i = 1; i < raw.length; i++) {
    const line = (raw[i] ?? '').trimEnd();
    if (line === '---' || line === '...') return isYamlMapping(raw.slice(1, i)) ? i : -1;
  }
  return -1;
}

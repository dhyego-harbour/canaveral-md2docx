// Decides whether the text between two leading `---` lines is a YAML mapping. This is a strict reader for the
// shapes front matter uses (block and flow mappings, sequences, quoted and explicit keys, scalars, flow
// collections, anchors and aliases), not a full YAML parser: anything it cannot prove valid is not front matter.
const BAD_START = /^[@`%,\]}]|^[-?:](?:\s|$)/;
const NAME = /[^\s,[\]{}]+/y;
const ESCAPES = '0abt\tnvfre "/\\N_LP\n';
const HEX_DIGITS: Record<string, number> = { x: 2, u: 4, U: 8 };

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function isBlank(line: string): boolean {
  const t = line.trim();
  return t === '' || t.startsWith('#');
}

interface Flow {
  s: string;
  p: number;
  anchors: Set<string>;
  eof: boolean;
}

// Records that the text ran out, so the caller can add the next line and retry.
function fail(f: Flow): false {
  if (f.p >= f.s.length) f.eof = true;
  return false;
}

function skipSpace(f: Flow): void {
  for (;;) {
    const ch = f.s[f.p];
    if (ch === undefined) return;
    if (/\s/.test(ch)) f.p++;
    else if (ch === '#' && (f.p === 0 || /\s/.test(f.s[f.p - 1] ?? ''))) {
      while (f.p < f.s.length && f.s[f.p] !== '\n') f.p++;
    } else return;
  }
}

function readName(f: Flow): string | undefined {
  NAME.lastIndex = f.p;
  const name = NAME.exec(f.s)?.[0];
  if (name !== undefined) f.p += name.length;
  return name;
}

function quoted(f: Flow): boolean {
  const q = f.s[f.p];
  f.p++;
  while (f.p < f.s.length) {
    const ch = f.s[f.p] ?? '';
    if (q === '"' && ch === '\\') {
      const e = f.s[f.p + 1] ?? '';
      const digits = HEX_DIGITS[e];
      if (digits !== undefined) {
        if (!new RegExp(`^[0-9a-fA-F]{${digits}}`).test(f.s.slice(f.p + 2))) return false;
        f.p += digits;
      } else if (e === '' || !ESCAPES.includes(e)) return false;
      f.p += 2;
    } else if (ch === q) {
      if (q === "'" && f.s[f.p + 1] === "'") f.p += 2;
      else {
        f.p++;
        return true;
      }
    } else f.p++;
  }
  f.eof = true;
  return false;
}

function plain(f: Flow): boolean {
  const first = f.s[f.p] ?? '';
  const next = f.s[f.p + 1] ?? ' ';
  if (/[\s,\]}@`|>%]/.test(first) || (/[-?:]/.test(first) && /[\s,[\]{}]/.test(next))) return fail(f);
  const start = f.p;
  while (f.p < f.s.length) {
    const ch = f.s[f.p] ?? '';
    const after = f.s[f.p + 1] ?? ' ';
    if (',[]{}'.includes(ch) || (ch === ':' && /[\s,[\]{}]/.test(after))) break;
    if (ch === '#' && /\s/.test(f.s[f.p - 1] ?? '')) break;
    f.p++;
  }
  return f.s.slice(start, f.p).trim() !== '';
}

// `[a, b: c]` and `{a: b, c}`: entries separated by commas, each closing bracket matching its opener.
function collection(f: Flow, close: string): boolean {
  f.p++;
  for (;;) {
    skipSpace(f);
    const ch = f.s[f.p];
    if (ch === undefined) return fail(f);
    if (ch === close) {
      f.p++;
      return true;
    }
    if (ch === ',') return false;
    if (ch === '?' && /\s/.test(f.s[f.p + 1] ?? '')) f.p++;
    if (!flowNode(f)) return false;
    skipSpace(f);
    if (f.s[f.p] === ':') {
      f.p++;
      skipSpace(f);
      const value = f.s[f.p];
      if (value === undefined) return fail(f);
      if (value !== ',' && value !== close && !flowNode(f)) return false;
      skipSpace(f);
    }
    const sep = f.s[f.p];
    if (sep === ',') f.p++;
    else if (sep !== close) return fail(f);
  }
}

function flowNode(f: Flow): boolean {
  skipSpace(f);
  for (;;) {
    const mark = f.s[f.p];
    if (mark !== '&' && mark !== '!') break;
    f.p++;
    const name = readName(f);
    if (mark === '&') {
      if (name === undefined) return false;
      f.anchors.add(name);
    }
    skipSpace(f);
  }
  const ch = f.s[f.p];
  if (ch === undefined) return fail(f);
  if (ch === '*') {
    f.p++;
    const name = readName(f);
    return name !== undefined && f.anchors.has(name);
  }
  if (ch === '[') return collection(f, ']');
  if (ch === '{') return collection(f, '}');
  if (ch === '"' || ch === "'") return quoted(f);
  return plain(f);
}

const QUOTED_KEY = /^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')\s*:(?=\s|$)/;
const PLAIN_START = /^(?:[^\s#&*!|>'"%@`{[\],?:-]|[?:-][^\s])/;

// A quoted or plain key followed by `:` and a space or the end of the line. A plain key may hold a `:` that is
// not followed by whitespace, as in `url:http: value`.
function keyOf(content: string): { key: string; length: number } | undefined {
  const quotedKey = QUOTED_KEY.exec(content);
  if (quotedKey?.[1] !== undefined) return { key: quotedKey[1], length: quotedKey[0].length };
  if (!PLAIN_START.test(content)) return undefined;
  const colon = /:(?=\s|$)/.exec(content);
  if (colon === null) return undefined;
  const key = content.slice(0, colon.index).trimEnd();
  return key === '' ? undefined : { key, length: colon.index + 1 };
}
const SEQ = /^-(?:\s|$)/;
const EXPLICIT = /^\?(?:\s|$)/;

function looksLikeMapping(content: string): boolean {
  return EXPLICIT.test(content) || keyOf(content) !== undefined;
}

class Reader {
  lines: string[];
  i = 0;
  anchors = new Set<string>();

  constructor(lines: string[]) {
    this.lines = lines;
  }

  skipBlank(): void {
    while (this.i < this.lines.length && isBlank(this.lines[this.i] ?? '')) this.i++;
  }

  peekIndent(): number {
    this.skipBlank();
    return this.i < this.lines.length ? indentOf(this.lines[this.i] ?? '') : -1;
  }

  // A quoted, flow or alias value that starts the text and may continue on later lines. Nothing else may follow.
  flowValue(first: string): boolean {
    let text = first;
    for (;;) {
      const f: Flow = { s: text, p: 0, anchors: this.anchors, eof: false };
      if (flowNode(f)) {
        skipSpace(f);
        return f.p >= f.s.length;
      }
      const next = this.lines[this.i];
      if (!f.eof || next === undefined) return false;
      text += `\n${next}`;
      this.i++;
    }
  }

  // A plain scalar, which may continue on more-indented lines. It cannot hold `: `, and a comment ends it.
  plainValue(first: string, indent: number): boolean {
    let text = first;
    for (;;) {
      if (/:(?:\s|$)/.test(text.replace(/(?:^|\s)#.*$/, ''))) return false;
      if (/(?:^|\s)#/.test(text)) return true;
      let j = this.i;
      while (j < this.lines.length && (this.lines[j] ?? '').trim() === '') j++;
      const next = this.lines[j];
      if (next === undefined || indentOf(next) <= indent || next.trim().startsWith('#')) return true;
      text = next.trim();
      this.i = j + 1;
    }
  }

  // A scalar or flow value that starts on the current line, whose text is `rest`. Consumes continuation lines.
  value(rest: string, indent: number): boolean {
    this.i++;
    const text = rest.replace(/^(?:[&!]\S*(?:\s+|$))+/, (m) => {
      const anchor = /&(\S+)/.exec(m)?.[1];
      if (anchor !== undefined) this.anchors.add(anchor);
      return '';
    });
    if (text === '' || text.startsWith('#')) return this.nested(indent);
    if (BAD_START.test(text)) return false;
    if (/^[|>]/.test(text)) return this.blockScalar(indent);
    if (/^[[{"'*]/.test(text)) return this.flowValue(text);
    return this.plainValue(text, indent);
  }

  blockScalar(indent: number): boolean {
    while (this.i < this.lines.length) {
      const line = this.lines[this.i] ?? '';
      if (line.trim() !== '' && indentOf(line) <= indent) break;
      this.i++;
    }
    return true;
  }

  // The value of an empty `key:` is null, a nested block, an indented scalar, or a sequence at the same indent.
  nested(indent: number): boolean {
    const next = this.peekIndent();
    if (next < 0) return true;
    const content = (this.lines[this.i] ?? '').trim();
    const isSeq = SEQ.test(content);
    if (next < indent || (next === indent && !isSeq)) return true;
    if (isSeq) return this.sequence(next);
    return looksLikeMapping(content) ? this.mapping(next) : this.value(content, indent);
  }

  sequence(indent: number): boolean {
    for (;;) {
      const at = this.peekIndent();
      const line = this.lines[this.i] ?? '';
      if (at !== indent || !SEQ.test(line.trim())) return at <= indent;
      const rest = line.trim().slice(1).trimStart();
      const offset = line.length - rest.length;
      if (rest === '') {
        this.i++;
        if (this.peekIndent() > indent && !this.nested(indent)) return false;
      } else if (SEQ.test(rest) || looksLikeMapping(rest)) {
        this.lines[this.i] = ' '.repeat(offset) + rest;
        if (!this.block(offset)) return false;
      } else if (!this.value(rest, indent)) return false;
    }
  }

  block(indent: number): boolean {
    return SEQ.test((this.lines[this.i] ?? '').trim()) ? this.sequence(indent) : this.mapping(indent);
  }

  mapping(indent: number): boolean {
    const keys = new Set<string>();
    let count = 0;
    for (;;) {
      const at = this.peekIndent();
      if (at < indent) return count > 0;
      if (at > indent) return false;
      const content = (this.lines[this.i] ?? '').trim();
      if (SEQ.test(content)) return count > 0;
      let rest: string;
      if (EXPLICIT.test(content)) {
        const keyText = content.slice(1).trim();
        if (keyText === '') {
          this.i++;
          if (this.peekIndent() > indent && !this.nested(indent)) return false;
        } else if (!this.value(keyText, indent)) return false;
        const after = this.peekIndent();
        const line = (this.lines[this.i] ?? '').trim();
        if (after === indent && /^:(?:\s|$)/.test(line)) {
          rest = line.slice(1).trim();
          if (!(rest === '' ? (this.i++, this.nested(indent)) : this.value(rest, indent))) return false;
        }
        count++;
        continue;
      }
      const found = keyOf(content);
      if (found === undefined) return false;
      rest = content.slice(found.length).trim();
      if (keys.has(found.key)) return false;
      keys.add(found.key);
      if (!(rest === '' ? (this.i++, this.nested(indent)) : this.value(rest, indent))) return false;
      count++;
    }
  }
}

export function isFrontMatter(body: string[]): boolean {
  if (body.some((l) => /^\s*\t/.test(l))) return false;
  const reader = new Reader([...body]);
  const at = reader.peekIndent();
  if (at < 0) return false;
  const first = (reader.lines[reader.i] ?? '').trim();
  const ok = first.startsWith('{') ? reader.value(first, at - 1) : reader.mapping(at);
  return ok && reader.peekIndent() < 0;
}

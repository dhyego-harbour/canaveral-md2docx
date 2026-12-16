// Decides whether the text between two leading `---` lines is a YAML mapping. This is a strict reader for the
// shapes front matter uses (block mappings and sequences, quoted and explicit keys, scalars, flow collections,
// anchors and aliases), not a full YAML parser: anything it cannot prove valid is not front matter.
const BAD_START = /^[@`]/;
const NAME = /[^\s,[\]{}]+/y;

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function isBlank(line: string): boolean {
  const t = line.trim();
  return t === '' || t.startsWith('#');
}

// Scans a value (possibly continued on later lines). Returns the open quote or flow depth left at the end.
function scan(text: string, anchors: Set<string>): { quote: string; depth: number; ok: boolean } {
  let quote = '';
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i] ?? '';
    if (quote !== '') {
      if (quote === '"' && ch === '\\') i++;
      else if (ch === quote) {
        if (quote === "'" && text[i + 1] === "'") i++;
        else quote = '';
      }
      continue;
    }
    const prev = i === 0 ? ' ' : (text[i - 1] ?? '');
    const atTokenStart = /[\s[{,]/.test(prev);
    if (ch === '#' && /\s/.test(prev)) break;
    if ((ch === '"' || ch === "'") && (atTokenStart || prev === ':')) quote = ch;
    else if (ch === '[' || ch === '{') {
      if (atTokenStart || depth > 0) depth++;
    } else if (ch === ']' || ch === '}') {
      if (depth > 0) depth--;
    } else if ((ch === '&' || ch === '*') && atTokenStart) {
      NAME.lastIndex = i + 1;
      const name = NAME.exec(text)?.[0];
      if (name === undefined) return { quote, depth, ok: false };
      if (ch === '&') anchors.add(name);
      else if (!anchors.has(name)) return { quote, depth, ok: false };
      i += name.length;
    }
  }
  return { quote, depth, ok: true };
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

  // A scalar or flow value that starts on the current line, whose text is `rest`. Consumes continuation lines.
  value(rest: string, indent: number): boolean {
    this.i++;
    let text = rest.replace(/^(?:[&!][^\s]*\s+)+/, (m) => {
      const anchor = /&([^\s]+)/.exec(m)?.[1];
      if (anchor !== undefined) this.anchors.add(anchor);
      return '';
    });
    if (text === '') return this.nested(indent);
    if (BAD_START.test(text)) return false;
    if (/^[|>]/.test(text)) return this.blockScalar(indent);
    const flow = /^[[{"']/.test(text);
    for (;;) {
      const state = scan(text, this.anchors);
      if (!state.ok) return false;
      if (state.quote === '' && state.depth === 0) break;
      const next = this.lines[this.i];
      if (next === undefined) return false;
      text += ` ${next.trim()}`;
      this.i++;
    }
    if (!flow && /:(?:\s|$)/.test(text.replace(/\s#.*$/, ''))) return false;
    // Plain scalars may continue on more-indented lines.
    while (this.i < this.lines.length && !isBlank(this.lines[this.i] ?? '') && indentOf(this.lines[this.i] ?? '') > indent) {
      if (flow) return false;
      this.i++;
    }
    return true;
  }

  blockScalar(indent: number): boolean {
    while (this.i < this.lines.length) {
      const line = this.lines[this.i] ?? '';
      if (line.trim() !== '' && indentOf(line) <= indent) break;
      this.i++;
    }
    return true;
  }

  // The value of an empty `key:` is null, a nested block, or a sequence at the same indent.
  nested(indent: number): boolean {
    const next = this.peekIndent();
    if (next < 0) return true;
    const content = (this.lines[this.i] ?? '').trim();
    const isSeq = /^-(\s|$)/.test(content);
    if (next < indent || (next === indent && !isSeq)) return true;
    return isSeq ? this.sequence(next) : next > indent && this.mapping(next);
  }

  sequence(indent: number): boolean {
    for (;;) {
      const at = this.peekIndent();
      const line = this.lines[this.i] ?? '';
      if (at !== indent || !/^-(\s|$)/.test(line.trim())) return at <= indent;
      const rest = line.trim().slice(1).trimStart();
      const offset = line.length - rest.length;
      if (rest === '') {
        this.i++;
        const next = this.peekIndent();
        if (next > indent && !this.block(next)) return false;
      } else if (/^-(\s|$)/.test(rest) || KEY.test(rest) || rest.startsWith('? ')) {
        this.lines[this.i] = ' '.repeat(offset) + rest;
        if (!this.block(offset)) return false;
      } else if (!this.value(rest, indent)) return false;
    }
  }

  block(indent: number): boolean {
    return /^-(\s|$)/.test((this.lines[this.i] ?? '').trim()) ? this.sequence(indent) : this.mapping(indent);
  }

  mapping(indent: number): boolean {
    const keys = new Set<string>();
    let count = 0;
    for (;;) {
      const at = this.peekIndent();
      if (at < indent) return count > 0;
      if (at > indent) return false;
      const content = (this.lines[this.i] ?? '').trim();
      if (/^-(\s|$)/.test(content)) return count > 0;
      let rest: string;
      if (/^\?(\s|$)/.test(content)) {
        const keyText = content.slice(1).trim();
        if (keyText === '') {
          this.i++;
          if (this.peekIndent() > indent && !this.block(this.peekIndent())) return false;
        } else if (!this.value(keyText, indent)) return false;
        const after = this.peekIndent();
        const line = (this.lines[this.i] ?? '').trim();
        if (after === indent && /^:(\s|$)/.test(line)) {
          rest = line.slice(1).trim();
          if (rest === '') this.i++;
          if (!(rest === '' ? this.nested(indent) : this.value(rest, indent))) return false;
        }
        count++;
        continue;
      }
      const match = KEY.exec(content);
      if (match?.[1] === undefined) return false;
      rest = content.slice(match[0].length).trim();
      if (keys.has(match[1])) return false;
      keys.add(match[1]);
      if (!(rest === '' ? (this.i++, this.nested(indent)) : this.value(rest, indent))) return false;
      count++;
    }
  }
}

// A quoted or plain key followed by `:` and a space or the end of the line.
const KEY = /^((?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^\s#&*!|>'"%@`{[\],?:-][^:]*?|[?:-][^\s:][^:]*?))\s*:(?=\s|$)/;

export function isFrontMatter(body: string[]): boolean {
  if (body.some((l) => /^\s*\t/.test(l))) return false;
  const reader = new Reader([...body]);
  const at = reader.peekIndent();
  if (at < 0) return false;
  return reader.mapping(at) && reader.peekIndent() < 0;
}

// Decides whether the text between a leading pair of `---` lines is a YAML mapping. No YAML library is
// installed, so this reads the structure the way a YAML 1.2 parser does (block and flow collections, quoted
// and plain scalars, block scalars, tags, anchors and aliases resolved in document order) and rejects
// anything invalid: a false "no" only turns the delimiters into rules, a false "yes" would discard content.
import { ALIAS, checkPlainStart, fail, flowEnd, keyText, props, quotedEnd } from './yamlflow.ts';

type Kind = 'map' | 'seq' | 'scalar' | 'empty';
type Key = { key: string; after: string; anchors: Set<string> };

const BLOCK_HEADER = /^[|>](?:[1-9][+-]?|[+-][1-9]?)?(?:\s+#.*|\s*)$/;
const TRAILING = /^(?:\s+#.*|\s*)$/;
const COLON = /^[ \t]*:(?:[ \t]|$)/;
const PLAIN_COLON = /:(?:\s|$)/;

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function isDash(text: string): boolean {
  return /^-(?:[ \t]|$)/.test(text);
}

function stripComment(text: string): string {
  const at = text.search(/\s#/);
  return (at === -1 ? text : text.slice(0, at)).trimEnd();
}

class Reader {
  lines: string[];
  ln = 0;
  anchors = new Set<string>();

  constructor(text: string) {
    this.lines = text.split('\n').map((l) => l.trimEnd());
  }

  // The next line that is not blank or a comment, or undefined at the end.
  peek(): string | undefined {
    while (this.ln < this.lines.length) {
      const line = this.lines[this.ln] ?? '';
      const trimmed = line.trim();
      if (trimmed !== '' && !trimmed.startsWith('#')) {
        if (/^ *\t/.test(line)) return fail();
        return line;
      }
      this.ln++;
    }
    return undefined;
  }

  document(): Kind {
    const kind = this.node(-1, false);
    if (this.peek() !== undefined) return fail();
    return kind;
  }

  // The block node indented deeper than `parent`; a sequence may also sit at the indent of a mapping key.
  node(parent: number, sameIndentSeq: boolean): Kind {
    const line = this.peek();
    if (line === undefined) return 'empty';
    const indent = indentOf(line);
    const text = line.slice(indent);
    if (indent < parent || (indent === parent && !(sameIndentSeq && isDash(text)))) return 'empty';
    if (isDash(text)) return this.seq(indent);
    if (this.scanKey(text) !== null) return this.map(indent);
    return this.value(text, parent, false);
  }

  // Splits an implicit mapping key off the front of `text`, or returns null when the line has none.
  scanKey(text: string): Key | null {
    const anchors = new Set(this.anchors);
    try {
      const p = props(text, 0);
      const body = text.slice(p.end);
      const ch = body[0];
      let key: string;
      let rest: string;
      if (ch === undefined) return null;
      if (ch === '"' || ch === "'") {
        const end = quotedEnd(body, 0);
        key = keyText(body.slice(0, end));
        rest = body.slice(end);
      } else if (ch === '[' || ch === '{') {
        const end = flowEnd(body, 0, anchors);
        key = body.slice(0, end);
        rest = body.slice(end);
      } else if (ch === '*') {
        const m = ALIAS.exec(body);
        if (m === null || !anchors.has(m[0].slice(1))) return null;
        key = m[0];
        rest = body.slice(key.length);
      } else {
        const limit = body.search(/\s#/);
        const colon = body.slice(0, limit === -1 ? body.length : limit).search(PLAIN_COLON);
        if (colon <= 0) return null;
        key = body.slice(0, colon).trimEnd();
        checkPlainStart(key);
        key = keyText(key);
        return this.keyResult(key, body.slice(colon + 1), p.anchor, anchors);
      }
      if (!COLON.test(rest)) return null;
      return this.keyResult(key, rest.replace(/^[ \t]*:/, ''), p.anchor, anchors);
    } catch {
      return null;
    }
  }

  keyResult(key: string, after: string, anchor: string | null, anchors: Set<string>): Key {
    if (anchor !== null) anchors.add(anchor);
    return { key, after, anchors };
  }

  map(indent: number): Kind {
    const keys = new Set<string>();
    for (;;) {
      const line = this.peek();
      if (line === undefined) break;
      const at = indentOf(line);
      if (at < indent) break;
      const text = line.slice(at);
      if (at > indent) return fail();
      if (isDash(text)) break;
      const entry = this.scanKey(text);
      if (entry === null || keys.has(entry.key)) return fail();
      keys.add(entry.key);
      this.anchors = entry.anchors;
      this.value(entry.after, indent, true);
    }
    return 'map';
  }

  seq(indent: number): Kind {
    for (;;) {
      const line = this.peek();
      if (line === undefined) break;
      const at = indentOf(line);
      if (at < indent) break;
      const text = line.slice(at);
      if (at > indent) return fail();
      if (!isDash(text)) break;
      const item = text.slice(1).trimStart();
      if (item === '' || item.startsWith('#')) {
        this.ln++;
      } else {
        // The item continues on this line, indented to where its text starts.
        this.lines[this.ln] = ' '.repeat(at + text.length - item.length) + item;
      }
      this.node(indent, false);
    }
    return 'seq';
  }

  // The value that starts with `rest` on the current line, under a parent indented `parent`.
  value(rest: string, parent: number, sameIndentSeq: boolean): Kind {
    const p = props(rest, 0);
    const body = rest.slice(p.end);
    let kind: Kind = 'scalar';
    if (body === '') {
      this.ln++;
      kind = this.node(parent, sameIndentSeq);
    } else if (body[0] === '|' || body[0] === '>') {
      if (!BLOCK_HEADER.test(body)) return fail();
      this.ln++;
      this.blockScalar(parent);
    } else if (body[0] === '*') {
      const m = ALIAS.exec(body);
      if (m === null || !this.anchors.has(m[0].slice(1)) || !TRAILING.test(body.slice(m[0].length))) return fail();
      this.ln++;
    } else if (body[0] === '"' || body[0] === "'" || body[0] === '[' || body[0] === '{') {
      kind = this.compound(body);
    } else {
      this.plain(body, parent);
    }
    if (p.anchor !== null) this.anchors.add(p.anchor);
    return kind;
  }

  blockScalar(parent: number): void {
    while (this.ln < this.lines.length) {
      const line = this.lines[this.ln] ?? '';
      if (line.trim() !== '' && indentOf(line) <= parent) break;
      this.ln++;
    }
  }

  // A quoted scalar or flow collection, which may continue over following lines.
  compound(body: string): Kind {
    const s = [body, ...this.lines.slice(this.ln + 1)].join('\n');
    const open = body[0];
    const end = open === '[' || open === '{' ? flowEnd(s, 0, this.anchors) : quotedEnd(s, 0);
    const consumed = s.slice(0, end);
    const remainder = s.slice(end).split('\n')[0] ?? '';
    if (!TRAILING.test(remainder)) return fail();
    this.ln += consumed.split('\n').length;
    if (open === '[') return 'seq';
    return open === '{' ? 'map' : 'scalar';
  }

  // A plain scalar and its continuation lines, which are indented deeper than `parent`.
  plain(body: string, parent: number): void {
    checkPlainStart(body);
    const first = stripComment(body);
    if (PLAIN_COLON.test(first)) return fail();
    let commented = first.length !== body.length;
    this.ln++;
    for (;;) {
      let next = this.ln;
      while (next < this.lines.length && (this.lines[next] ?? '').trim() === '') next++;
      const line = this.lines[next];
      if (line === undefined || indentOf(line) <= parent) return;
      const text = line.trim();
      if (commented) return fail();
      if (text.startsWith('#')) {
        commented = true;
      } else {
        const content = stripComment(text);
        if (PLAIN_COLON.test(content)) return fail();
        commented = content.length !== text.length;
      }
      this.ln = next + 1;
    }
  }
}

export function isYamlMapping(text: string): boolean {
  try {
    return new Reader(text).document() === 'map';
  } catch {
    return false;
  }
}

// A YAML checker for front matter. It does not build values: `isYamlMapping` only answers whether the lines
// are one valid YAML document whose root is a mapping. It reads block and flow collections, plain, quoted and
// block scalars, comments, anchors, tags and aliases. Explicit `? ` keys and flow collections used as keys
// are not read, so a block that uses them is not front matter.
type Kind = 'map' | 'seq' | 'scalar';

const SEQ_ENTRY = /^-(?:[ \t]|$)/;
const PROPERTY = /^(?:&\S+|![^\s]*)(?:[ \t]+|$)/;
const BLOCK_SCALAR = /^[|>](?:[1-9][+-]?|[+-][1-9]?)?(?:[ \t]+#.*|[ \t]*)$/;
const MAP_VALUE = /:(?:[ \t]|$)/;
const PLAIN_INDICATOR = /^[,[\]{}#&*!|>'"%@`]/;
const DOUBLE_ESCAPE = /^(?:[0abt\tnvfre "/\\N_LP]|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8})/;
const FLOW_INDICATORS = ',[]{}';

function isBlank(line: string): boolean {
  const t = line.trim();
  return t === '' || t.startsWith('#');
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

function isSpace(ch: string | undefined): boolean {
  return ch === ' ' || ch === '\t';
}

// Finds the end of a quoted scalar that sits on one line; -1 if it does not close there.
function quotedEnd(text: string): number {
  const quote = text[0];
  for (let i = 1; i < text.length; i++) {
    if (quote === '"' && text[i] === '\\') {
      const escape = DOUBLE_ESCAPE.exec(text.slice(i + 1));
      if (escape === null) return -1;
      i += escape[0].length;
    } else if (quote === "'" && text[i] === "'" && text[i + 1] === "'") {
      i++;
    } else if (text[i] === quote) {
      return i + 1;
    }
  }
  return -1;
}

// Reads `key:` at the start of a line. Returns the key and where the value starts.
function splitKey(text: string): { key: string; offset: number } | undefined {
  let skip = 0;
  for (let p = PROPERTY.exec(text); p !== null && skip + p[0].length < text.length; p = PROPERTY.exec(text.slice(skip))) {
    skip += p[0].length;
  }
  const body = text.slice(skip);
  const first = body[0];
  if (first === '"' || first === "'") {
    const end = quotedEnd(body);
    if (end < 0) return undefined;
    const after = /^[ \t]*:(?:[ \t]+|$)/.exec(body.slice(end));
    return after === null ? undefined : { key: body.slice(0, end), offset: skip + end + after[0].length };
  }
  if (first === undefined || PLAIN_INDICATOR.test(body) || /^[-?:](?:[ \t]|$)/.test(body)) return undefined;
  const colon = MAP_VALUE.exec(body);
  if (colon === null) return undefined;
  const key = body.slice(0, colon.index).trimEnd();
  if (key === '' || /(?:^|[ \t])#/.test(key)) return undefined;
  const spaces = /^[ \t]*/.exec(body.slice(colon.index + 1))?.[0].length ?? 0;
  return { key, offset: skip + colon.index + 1 + spaces };
}

export function isYamlMapping(body: string[]): boolean {
  const lines = body.map((l) => l.trimEnd());
  let row = 0;
  let col = 0;
  // Lines of a flow collection or quoted scalar must be indented deeper than this.
  let minIndent = -1;

  const skipBlank = (): void => {
    while (row < lines.length && isBlank(lines[row] ?? '')) row++;
  };

  const nextRow = (): boolean => {
    row++;
    col = 0;
    const line = lines[row];
    if (line === undefined) return false;
    return line.trim() === '' || indentOf(line) > minIndent;
  };

  // The rest of the line after a flow collection or quoted scalar may only hold a comment.
  const tail = (): boolean => {
    const line = lines[row] ?? '';
    let c = col;
    while (c < line.length && isSpace(line[c])) c++;
    if (c < line.length && !(c > col && line[c] === '#')) return false;
    row++;
    return true;
  };

  const skipFlowSpace = (): boolean => {
    for (;;) {
      const line = lines[row] ?? '';
      while (col < line.length && isSpace(line[col])) col++;
      if (col < line.length && line[col] === '#' && (col === 0 || isSpace(line[col - 1]))) col = line.length;
      if (col < line.length) return true;
      if (!nextRow()) return false;
    }
  };

  // A quoted scalar that may run over several lines; `col` is on the opening quote.
  const quoted = (): boolean => {
    const quote = lines[row]?.[col];
    col++;
    for (;;) {
      const line = lines[row] ?? '';
      if (col >= line.length) {
        if (!nextRow()) return false;
        continue;
      }
      const ch = line[col];
      if (quote === '"' && ch === '\\') {
        if (col + 1 >= line.length) {
          col = line.length;
        } else {
          const escape = DOUBLE_ESCAPE.exec(line.slice(col + 1));
          if (escape === null) return false;
          col += 1 + escape[0].length;
        }
      } else if (quote === "'" && ch === "'" && line[col + 1] === "'") {
        col += 2;
      } else {
        col++;
        if (ch === quote) return true;
      }
    }
  };

  const flowPlain = (): boolean => {
    const start = lines[row]?.[col] ?? '';
    const next = lines[row]?.[col + 1];
    if (PLAIN_INDICATOR.test(start) || (/[-?:]/.test(start) && (next === undefined || isSpace(next) || FLOW_INDICATORS.includes(next)))) {
      return false;
    }
    for (;;) {
      const line = lines[row] ?? '';
      while (col < line.length) {
        const ch = line[col] ?? '';
        const after = line[col + 1];
        if (FLOW_INDICATORS.includes(ch)) break;
        if (ch === ':' && (after === undefined || isSpace(after) || FLOW_INDICATORS.includes(after))) break;
        if (ch === '#' && isSpace(line[col - 1])) break;
        col++;
      }
      if (col < line.length) return true;
      // A plain scalar goes on over a line break unless the next line starts with a flow token.
      let r = row + 1;
      while (r < lines.length && (lines[r] ?? '').trim() === '') r++;
      const more = lines[r];
      if (more === undefined || indentOf(more) <= minIndent || /^[ \t]*[,\]}:#]/.test(more)) return true;
      row = r;
      col = indentOf(more);
    }
  };

  const flowNode = (): Kind | undefined => {
    if (!skipFlowSpace()) return undefined;
    const ch = lines[row]?.[col];
    if (ch === '[') return flowCollection(']') ? 'seq' : undefined;
    if (ch === '{') return flowCollection('}') ? 'map' : undefined;
    if (ch === '"' || ch === "'") return quoted() ? 'scalar' : undefined;
    if (ch === '&' || ch === '!' || ch === '*') {
      const line = lines[row] ?? '';
      while (col < line.length && !isSpace(line[col]) && !FLOW_INDICATORS.includes(line[col] ?? '')) col++;
      if (ch === '*') return 'scalar';
      if (!skipFlowSpace()) return undefined;
      const next = lines[row]?.[col] ?? '';
      return FLOW_INDICATORS.includes(next) || next === ':' ? 'scalar' : flowNode();
    }
    return flowPlain() ? 'scalar' : undefined;
  };

  // Reads `[...]` or `{...}`; `col` is on the opening bracket. Entries may be `key: value` pairs.
  const flowCollection = (close: string): boolean => {
    col++;
    for (;;) {
      if (!skipFlowSpace()) return false;
      if (lines[row]?.[col] === close) {
        col++;
        return true;
      }
      if (lines[row]?.[col] === ',' || (lines[row]?.[col] === ':' && close === ']')) return false;
      if (lines[row]?.[col] !== ':' && flowNode() === undefined) return false;
      if (!skipFlowSpace()) return false;
      if (lines[row]?.[col] === ':') {
        col++;
        if (!skipFlowSpace()) return false;
        const next = lines[row]?.[col];
        if (next !== ',' && next !== close && flowNode() === undefined) return false;
        if (!skipFlowSpace()) return false;
      }
      const sep = lines[row]?.[col];
      if (sep === ',') col++;
      else if (sep !== close) return false;
    }
  };

  // Reads the value that starts at column `c` of the current line. `parent` is the indent of the owning key
  // or sequence; lines of the value must be indented deeper.
  const inlineValue = (parent: number, c: number): boolean => {
    let text = (lines[row] ?? '').slice(c);
    for (let p = PROPERTY.exec(text); p !== null; p = PROPERTY.exec(text)) {
      c += p[0].length;
      text = text.slice(p[0].length);
    }
    if (text === '' || (text.startsWith('#') && c > 0 && isSpace(lines[row]?.[c - 1]))) return emptyValue(parent, true);
    const ch = text[0];
    minIndent = parent;
    col = c;
    if (ch === '[' || ch === '{') return flowNode() !== undefined && tail();
    if (ch === '"' || ch === "'") return quoted() && tail();
    if (ch === '|' || ch === '>') {
      if (!BLOCK_SCALAR.test(text)) return false;
      row++;
      while (row < lines.length && ((lines[row] ?? '').trim() === '' || indentOf(lines[row] ?? '') > parent)) row++;
      return true;
    }
    if (ch === '*') {
      if (!/^\*\S+(?:[ \t]+#.*)?$/.test(text)) return false;
      row++;
      return true;
    }
    if (PLAIN_INDICATOR.test(text) || /^[-?:](?:[ \t]|$)/.test(text)) return false;
    let line = text;
    for (;;) {
      const comment = /(?:^|[ \t])#/.exec(line);
      const content = comment === null ? line : line.slice(0, comment.index);
      if (MAP_VALUE.test(content)) return false;
      row++;
      if (comment !== null) return true;
      let r = row;
      while (r < lines.length && (lines[r] ?? '').trim() === '') r++;
      const more = lines[r];
      if (more === undefined || indentOf(more) <= parent || more.trim().startsWith('#')) return true;
      row = r;
      line = more.trim();
    }
  };

  // A key or sequence entry with nothing after it: the value is a nested node on the following lines, or null.
  const emptyValue = (parent: number, seqOk: boolean): boolean => {
    row++;
    skipBlank();
    const line = lines[row];
    if (line === undefined) return true;
    const m = indentOf(line);
    if (m > parent) return blockNode(parent) !== undefined;
    if (seqOk && m === parent && SEQ_ENTRY.test(line.slice(m))) return blockSequence(m);
    return true;
  };

  const blockMapping = (n: number): boolean => {
    const seen = new Set<string>();
    for (;;) {
      skipBlank();
      const line = lines[row];
      if (line === undefined) return true;
      const m = indentOf(line);
      if (m < n) return true;
      if (m > n) return false;
      const key = splitKey(line.slice(n));
      if (key === undefined || seen.has(key.key)) return false;
      seen.add(key.key);
      if (!inlineValue(n, n + key.offset)) return false;
    }
  };

  const blockSequence = (n: number): boolean => {
    for (;;) {
      skipBlank();
      const line = lines[row];
      if (line === undefined) return true;
      const m = indentOf(line);
      if (m < n) return true;
      if (m > n) return false;
      const text = line.slice(n);
      if (!SEQ_ENTRY.test(text)) return true;
      const spaces = /^-([ \t]*)/.exec(text)?.[1]?.length ?? 0;
      const content = text.slice(1 + spaces);
      if (content === '' || (spaces > 0 && content.startsWith('#'))) {
        if (!emptyValue(n, false)) return false;
      } else {
        // The entry's content sits at its own column, so blank out the dash and read it as a node there.
        lines[row] = ' '.repeat(n + 1 + spaces) + content;
        if (blockNode(n) === undefined) return false;
      }
    }
  };

  // Reads the node that starts on the current line, at its indentation.
  const blockNode = (parent: number): Kind | undefined => {
    const line = lines[row] ?? '';
    const m = indentOf(line);
    const text = line.slice(m);
    if (SEQ_ENTRY.test(text)) return blockSequence(m) ? 'seq' : undefined;
    if (splitKey(text) !== undefined) return blockMapping(m) ? 'map' : undefined;
    return inlineValue(parent, m) ? 'scalar' : undefined;
  };

  skipBlank();
  const first = lines[row];
  if (first === undefined) return false;
  let kind: Kind | undefined;
  if (first.trimStart().startsWith('{')) {
    minIndent = -1;
    col = indentOf(first);
    kind = flowNode() === 'map' && tail() ? 'map' : undefined;
  } else {
    kind = blockNode(-1);
  }
  if (kind !== 'map') return false;
  skipBlank();
  return row >= lines.length;
}

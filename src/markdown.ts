// A tiny Markdown reader. Today it knows headings, paragraphs, pipe tables, code and rules; a new block kind
// adds a member to `Block` and a case in `parseMarkdown`, and `convert.ts` renders it.
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type Block =
  | { kind: 'heading'; level: HeadingLevel; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'code'; lines: string[] }
  | { kind: 'thematicBreak' };

const HEADING = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const UNESCAPED_PIPE = /(?:^|[^\\])\|/;
const DELIMITER_CELL = /^:?-+:?$/;
const THEMATIC_BREAK = /^([-*_])(?:[ \t]*\1){2,}$/;
const SETEXT_H2 = /^-+$/;
const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const PLAIN_KEY = /^[^\s#:'"-].*?:(?=\s|$)/;
const QUOTED_KEY_END = /^[ \t]*:(?=\s|$)/;
const QUOTE_PREFIX = /^ {0,3}>( ?)/;
const LIST_PREFIX = /^( {0,3})(?:[-+*]|\d{1,9}[.)])([ \t]+|$)/;

// One container prefix: a blockquote marker, or a list marker with the width of its content offset.
type Container = { quote: true } | { quote: false; width: number };

// Splits a pipe row into trimmed cells. Outer pipes are optional and an escaped pipe is a literal one.
export function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && line[i + 1] === '|') {
      cell += '|';
      i++;
    } else if (ch === '|') {
      cells.push(cell);
      cell = '';
    } else {
      cell += ch;
    }
  }
  cells.push(cell);
  if (line.startsWith('|')) cells.shift();
  if (line.endsWith('|') && !line.endsWith('\\|')) cells.pop();
  return cells.map((c) => c.trim());
}

function isDelimiterRow(line: string, columns: number): boolean {
  const cells = splitRow(line);
  return cells.length === columns && cells.every((c) => DELIMITER_CELL.test(c));
}

function fit(cells: string[], columns: number): string[] {
  return Array.from({ length: columns }, (_, i) => cells[i] ?? '');
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

// Strips one blockquote or list marker. The spaces after it stay, so indentation rules still apply.
function stripContainer(line: string): { container: Container; rest: string } | undefined {
  const quote = QUOTE_PREFIX.exec(line);
  if (quote !== null) return { container: { quote: true }, rest: line.slice(quote[0].length) };
  const list = LIST_PREFIX.exec(line);
  if (list === null) return undefined;
  const markerEnd = list[0].length - (list[2] ?? '').length;
  // The whitespace after the marker counts in columns, with a tab running to the next multiple of four.
  let col = markerEnd;
  for (const ch of list[2] ?? '') col += ch === '\t' ? 4 - (col % 4) : 1;
  // Five or more spaces after the marker start indented code, so the content offset is one space.
  const spaces = col - markerEnd;
  const used = spaces > 4 ? 1 : spaces;
  const rest = eatColumns(' '.repeat(markerEnd) + line.slice(markerEnd), markerEnd + used).rest;
  return { container: { quote: false, width: markerEnd + used }, rest };
}

function containersOf(line: string): { containers: Container[]; rest: string } {
  const containers: Container[] = [];
  let rest = line;
  for (let next = stripContainer(rest); next !== undefined; next = stripContainer(rest)) {
    containers.push(next.container);
    rest = next.rest;
  }
  return { containers, rest };
}

// A rule on its own line, or nested in a blockquote or list item (`> ---`, `- ***`). Four spaces of
// indentation make indented code instead.
function isThematicBreak(line: string): boolean {
  for (let rest: string | undefined = line; rest !== undefined; rest = stripContainer(rest)?.rest) {
    if (indentOf(rest) < 4 && THEMATIC_BREAK.test(rest.trim())) return true;
  }
  return false;
}

// Reads a mapping key at the start of a line and returns the text after its colon. A quoted key may
// contain colons; a plain key ends at the first colon followed by whitespace.
function readKey(text: string): string | undefined {
  const quote = text[0];
  if (quote === '"' || quote === "'") {
    for (let i = 1; i < text.length; i++) {
      if (quote === '"' && text[i] === '\\') i++;
      else if (quote === "'" && text[i] === "'" && text[i + 1] === "'") i++;
      else if (text[i] === quote) {
        const end = QUOTED_KEY_END.exec(text.slice(i + 1));
        return end === null ? undefined : text.slice(i + 1 + end[0].length);
      }
    }
    return undefined;
  }
  const key = PLAIN_KEY.exec(text);
  return key === null ? undefined : text.slice(key[0].length);
}

// Tracks open quotes and flow collections across lines. Returns false for text after a closed top-level
// quoted scalar.
function scanValue(value: string, state: { quote: string; depth: number }): boolean {
  let prev = state.depth > 0 ? ',' : '';
  let closed = false;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i] ?? '';
    if (state.quote !== '') {
      if (state.quote === '"' && ch === '\\') i++;
      else if (ch === "'" && state.quote === "'" && value[i + 1] === "'") i++;
      else if (ch === state.quote) {
        state.quote = '';
        prev = ch;
        closed = state.depth === 0;
      }
      continue;
    }
    if (ch === '#' && (i === 0 || /\s/.test(value[i - 1] ?? ''))) break;
    if (/\s/.test(ch)) continue;
    if (closed) return false;
    if ((ch === '"' || ch === "'") && (prev === '' || '[{,:'.includes(prev))) state.quote = ch;
    else if (ch === '[' || ch === '{') state.depth++;
    else if (ch === ']' || ch === '}') state.depth = Math.max(0, state.depth - 1);
    prev = ch;
  }
  return true;
}

// Checks the lines between front matter delimiters as one YAML mapping: every unindented line is a comment,
// a top-level key or a list item after a key, there is at least one key, and quoted scalars and flow
// collections are closed.
function isYamlBlock(body: string[]): boolean {
  let keys = 0;
  const state = { quote: '', depth: 0 };
  for (const line of body) {
    const text = line.trimEnd();
    const open = state.quote !== '' || state.depth > 0;
    if (!open && (text.trim() === '' || text.trim().startsWith('#'))) continue;
    if (open) {
      if (!scanValue(text, state)) return false;
    } else if (indentOf(text) === 0) {
      const value = readKey(text);
      if (value === undefined) {
        if (keys === 0 || !/^-(?:\s|$)/.test(text)) return false;
      } else {
        keys++;
        if (/^\s*["'[{]/.test(value) && !scanValue(value, state)) return false;
      }
    }
  }
  return keys > 0 && state.depth === 0 && state.quote === '';
}

// YAML front matter is `---` on the first line up to the next unindented `---` or `...`; returns the index
// after it. The block between must read as YAML, otherwise the opening `---` is a rule.
function frontMatterEnd(all: string[]): number {
  if (all[0]?.trimEnd() !== '---') return 0;
  for (let i = 1; i < all.length; i++) {
    const line = all[i]?.trimEnd();
    if (line === '---' || line === '...') return isYamlBlock(all.slice(1, i)) ? i + 1 : 0;
  }
  return 0;
}

// Drops up to `columns` columns of leading whitespace, counting a tab to the next multiple of four. A tab
// that straddles the edge leaves its remaining columns as spaces; tabs past the edge stay literal.
function eatColumns(line: string, columns: number): { rest: string; short: boolean } {
  let col = 0;
  let i = 0;
  while (col < columns && i < line.length) {
    const ch = line[i];
    if (ch === ' ') {
      col++;
    } else if (ch === '\t') {
      const width = 4 - (col % 4);
      if (col + width > columns) return { rest: ' '.repeat(col + width - columns) + line.slice(i + 1), short: false };
      col += width;
    } else {
      break;
    }
    i++;
  }
  return { rest: line.slice(i), short: col < columns };
}

// Removes the container prefixes a fenced block opened under; undefined once the line leaves them.
function unwrap(line: string, containers: Container[]): string | undefined {
  let rest = line;
  for (const c of containers) {
    if (c.quote) {
      const quote = QUOTE_PREFIX.exec(rest);
      if (quote === null) return undefined;
      rest = rest.slice(quote[0].length);
    } else if (rest.trim() !== '') {
      const eaten = eatColumns(rest, c.width);
      if (eaten.short) return undefined;
      rest = eaten.rest;
    }
  }
  return rest;
}

// Reads the lines of a fence opened before `start`. Only a line of the same character, at least as long
// as the opener, closes it. Returns the code and the index of the last line consumed.
function readFence(lines: string[], start: number, containers: Container[], fence: string, indent: number) {
  const close = new RegExp(`^ {0,3}${fence[0] === '`' ? '`' : '~'}{${fence.length},}[ \\t]*$`);
  const code: string[] = [];
  for (let i = start; i < lines.length; i++) {
    const rest = unwrap(lines[i] ?? '', containers);
    if (rest === undefined) return { code, end: i - 1 };
    if (close.test(rest)) return { code, end: i };
    code.push(eatColumns(rest, indent).rest);
  }
  return { code, end: lines.length };
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  let bodies: string[] = [];
  let bufferQuotes = 0;
  let bufferWidth = 0;
  let active: Container[] = [];
  let afterList = false;
  const flush = (): void => {
    if (lines.length > 0) blocks.push({ kind: 'paragraph', text: lines.join(' ') });
    lines = [];
    bodies = [];
  };
  // Source whitespace matters for block structure and code, so lines are only trimmed where text is read.
  const src = source.replace(/\r\n?/g, '\n').split('\n');
  const raw = src.map((l) => l.replace(/^[ \t]+/, (m) => m.replace(/\t/g, '    ')));
  const all = raw.map((l) => l.trim());
  for (let i = frontMatterEnd(raw); i < all.length; i++) {
    const text = raw[i] ?? '';
    const line = all[i] ?? '';
    if (line === '') {
      flush();
      continue;
    }
    const found = containersOf(text);
    const { containers } = found;
    let rest = found.rest;
    // A quote marker with nothing after it is a blank line.
    if (rest.trim() === '' && containers[containers.length - 1]?.quote === true) {
      flush();
      continue;
    }
    // A quote opens a new block, so it cannot continue an earlier paragraph.
    if (lines.length > 0 && QUOTE_PREFIX.test(text) && containers.filter((c) => c.quote).length !== bufferQuotes) flush();
    // A continuation line without its own list marker sits inside the list item the previous lines opened,
    // so a fence or rule on it is read relative to that item's content offset.
    let fenceContainers = containers;
    let inner: string | undefined;
    if (active.length > 0 && !containers.some((c) => !c.quote)) {
      inner = unwrap(text, active);
      if (inner === undefined) active = [];
      else if (FENCE_OPEN.test(inner)) {
        fenceContainers = active;
        rest = inner;
      }
    }
    const quotes = containers.filter((c) => c.quote).length;
    const hasList = containers.some((c) => !c.quote);
    if (hasList) active = containers;
    const indent = indentOf(rest);
    const opener = FENCE_OPEN.exec(rest);
    const fence = opener?.[1];
    if (fence !== undefined && !(fence[0] === '`' && (opener?.[2] ?? '').includes('`'))) {
      flush();
      const read = readFence(src, i + 1, fenceContainers, fence, indent);
      blocks.push({ kind: 'code', lines: read.code });
      i = read.end;
      afterList = hasList || fenceContainers !== containers;
      continue;
    }
    // Dashes only underline a plain paragraph; after a list item they are a rule unless indented into the
    // item's content, which starts `bufferWidth` columns in.
    const setext =
      lines.length > 0 && SETEXT_H2.test(rest.trim()) && !hasList && quotes === bufferQuotes &&
      indent >= bufferWidth && indent - bufferWidth < 4;
    if (setext) {
      blocks.push({ kind: 'heading', level: 2, text: bodies.join(' ') });
      lines = [];
      bodies = [];
      continue;
    }
    if (isThematicBreak(inner ?? text)) {
      flush();
      blocks.push({ kind: 'thematicBreak' });
      afterList = false;
      continue;
    }
    // Only an indented rule marker is claimed as code; other indented lines keep their earlier handling.
    if (containers.length === 0 && indent >= 4 && lines.length === 0 && !afterList && THEMATIC_BREAK.test(line)) {
      const code: string[] = [];
      for (; i < raw.length && indentOf(raw[i] ?? '') >= 4 && THEMATIC_BREAK.test(all[i] ?? ''); i++) {
        code.push(eatColumns(src[i] ?? '', 4).rest);
      }
      i--;
      blocks.push({ kind: 'code', lines: code });
      continue;
    }
    afterList = hasList || (afterList && indent > 0);
    const heading = HEADING.exec(line);
    if (heading?.[1] !== undefined && heading[2] !== undefined) {
      flush();
      blocks.push({ kind: 'heading', level: heading[1].length as HeadingLevel, text: heading[2] });
      continue;
    }
    if (UNESCAPED_PIPE.test(line)) {
      const header = splitRow(line);
      if (isDelimiterRow(all[i + 1] ?? '', header.length)) {
        flush();
        const rows: string[][] = [];
        i += 2;
        for (; i < all.length; i++) {
          const row = all[i] ?? '';
          if (!row.includes('|') || HEADING.test(row)) break;
          rows.push(fit(splitRow(row), header.length));
        }
        i--;
        blocks.push({ kind: 'table', header, rows });
        continue;
      }
    }
    if (lines.length === 0) {
      bufferQuotes = quotes;
      bufferWidth = containers.reduce((sum, c) => sum + (c.quote ? 0 : c.width), 0);
    }
    lines.push(line);
    bodies.push(rest.trim());
  }
  flush();
  return blocks;
}

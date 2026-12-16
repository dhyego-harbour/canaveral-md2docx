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
const FRONT_MATTER_KEY = /^[^\s#:-][^:]*:(?:\s|$)/;
const QUOTE_PREFIX = /^ {0,3}>( ?)/;
const LIST_PREFIX = /^( {0,3})(?:[-+*]|\d{1,9}[.)])( +|$)/;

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
  const spaces = list[2] ?? '';
  // Five or more spaces after the marker start indented code, so the content offset is one space.
  const used = spaces.length > 4 ? 1 : spaces.length;
  const width = list[0].length - spaces.length + used;
  return { container: { quote: false, width }, rest: line.slice(width) };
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

// Checks the lines between front matter delimiters as one YAML block: every line is a comment, a top-level
// key, a list item or an indented continuation, there is at least one key, and flow collections are closed.
function isYamlBlock(body: string[]): boolean {
  let keys = 0;
  let depth = 0;
  for (const line of body) {
    const text = line.trimEnd();
    if (text.trim() === '' || text.trim().startsWith('#')) continue;
    if (depth === 0 && indentOf(text) === 0) {
      if (FRONT_MATTER_KEY.test(text)) keys++;
      else if (keys === 0 || !/^-(?:\s|$)/.test(text)) return false;
    }
    const value = depth === 0 ? text.slice(text.indexOf(':') + 1).trim() : text;
    if (depth > 0 || /^[[{]/.test(value)) {
      let quote = '';
      for (const ch of value) {
        if (quote !== '') quote = ch === quote ? '' : quote;
        else if (ch === '"' || ch === "'") quote = ch;
        else if (ch === '[' || ch === '{') depth++;
        else if (ch === ']' || ch === '}') depth = Math.max(0, depth - 1);
      }
    }
  }
  return keys > 0 && depth === 0;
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
    // A fence on a continuation line sits inside the list item the previous lines opened.
    let fenceContainers = containers;
    if (containers.length === 0 && active.length > 0) {
      const inner = unwrap(text, active);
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
    if (isThematicBreak(text)) {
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

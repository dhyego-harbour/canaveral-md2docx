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
const FRONT_MATTER_KEY = /^(?:#|[^\s#:][^:]*:(?:\s|$))/;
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

// YAML front matter is `---` on the first line up to the next unindented `---` or `...`; returns the index
// after it. A blank or non-YAML second line means the opening `---` is a rule.
function frontMatterEnd(all: string[]): number {
  if (all[0]?.trimEnd() !== '---' || !FRONT_MATTER_KEY.test(all[1] ?? '')) return 0;
  for (let i = 2; i < all.length; i++) {
    const line = all[i]?.trimEnd();
    if (line === '---' || line === '...') return i + 1;
  }
  return 0;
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
      if (indentOf(rest) < c.width) return undefined;
      rest = rest.slice(c.width);
    }
  }
  return rest;
}

// Reads the lines of a fence opened before `start`. Only a line of the same character, at least as long
// as the opener, closes it. Returns the code and the index of the last line consumed.
function readFence(lines: string[], start: number, containers: Container[], fence: string, indent: number) {
  const close = new RegExp(`^ {0,3}${fence[0] === '`' ? '`' : '~'}{${fence.length},}[ \\t]*$`);
  const strip = new RegExp(`^ {0,${indent}}`);
  const code: string[] = [];
  for (let i = start; i < lines.length; i++) {
    const rest = unwrap(lines[i] ?? '', containers);
    if (rest === undefined) return { code, end: i - 1 };
    if (close.test(rest)) return { code, end: i };
    code.push(rest.replace(strip, ''));
  }
  return { code, end: lines.length };
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  let bodies: string[] = [];
  let bufferQuotes = 0;
  let bufferList = false;
  let afterList = false;
  const flush = (): void => {
    if (lines.length > 0) blocks.push({ kind: 'paragraph', text: lines.join(' ') });
    lines = [];
    bodies = [];
  };
  // Source whitespace matters for block structure and code, so lines are only trimmed where text is read.
  const raw = source
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((l) => l.replace(/^[ \t]+/, (m) => m.replace(/\t/g, '    ')));
  const all = raw.map((l) => l.trim());
  for (let i = frontMatterEnd(raw); i < all.length; i++) {
    const text = raw[i] ?? '';
    const line = all[i] ?? '';
    if (line === '') {
      flush();
      continue;
    }
    const { containers, rest } = containersOf(text);
    const quotes = containers.filter((c) => c.quote).length;
    const hasList = containers.some((c) => !c.quote);
    const indent = indentOf(rest);
    const opener = FENCE_OPEN.exec(rest);
    const fence = opener?.[1];
    if (fence !== undefined && !(fence[0] === '`' && (opener?.[2] ?? '').includes('`'))) {
      flush();
      const read = readFence(raw, i + 1, containers, fence, indent);
      blocks.push({ kind: 'code', lines: read.code });
      i = read.end;
      afterList = hasList;
      continue;
    }
    // Dashes only underline a plain paragraph; after a list item they are a rule unless indented into it.
    const setext =
      lines.length > 0 && SETEXT_H2.test(rest.trim()) && indent < 4 && !hasList && quotes === bufferQuotes &&
      (!bufferList || indent >= 2);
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
    if (containers.length === 0 && indent >= 4 && lines.length === 0 && !afterList) {
      const code: string[] = [];
      for (; i < raw.length; i++) {
        const next = raw[i] ?? '';
        if (next.trim() !== '' && indentOf(next) < 4) break;
        code.push(next.slice(4));
      }
      i--;
      while (code[code.length - 1]?.trim() === '') code.pop();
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
      bufferList = hasList;
    }
    lines.push(line);
    bodies.push(rest.trim());
  }
  flush();
  return blocks;
}

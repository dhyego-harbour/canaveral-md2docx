import { isMap, parseDocument } from 'yaml';

// A tiny Markdown reader. Today it knows headings, paragraphs and pipe tables; a new block kind adds a
// member to `Block` and a case in `parseMarkdown`, and `convert.ts` renders it.
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type Block =
  | { kind: 'heading'; level: HeadingLevel; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'thematicBreak' }
  | { kind: 'code'; lines: string[] }
  | { kind: 'table'; header: string[]; rows: string[][] };

const HEADING = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const UNESCAPED_PIPE = /(?:^|[^\\])\|/;
const BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const SETEXT_H2 = /^ {0,3}-+[ \t]*$/;
const FENCE_OPEN = /^( {0,3})(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/;
const QUOTE = /^ {0,3}>/;
const ITEM = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$)/;
const DELIMITER_CELL = /^:?-+:?$/;

// A blockquote or list item the current line sits in; `width` is the indent a list item's content needs.
interface Container {
  kind: 'quote' | 'list';
  width: number;
}

// A paragraph line keeps its container markers (`orig`) as the converter always has; `text` is what is left
// of it inside the containers, which only a setext heading uses.
interface Entry {
  orig: string;
  text: string;
}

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

// Expands the tabs in the leading whitespace of `s`, which starts at column `col`, to tab stops of four.
function norm(s: string, col: number): string {
  let out = '';
  let c = col;
  let k = 0;
  for (; k < s.length; k++) {
    if (s[k] === ' ') {
      out += ' ';
      c++;
    } else if (s[k] === '\t') {
      const w = 4 - (c % 4);
      out += ' '.repeat(w);
      c += w;
    } else break;
  }
  return out + s.slice(k);
}

// Consumes a quote marker and the one optional space after it; `col` is the column the marker started at.
function eatQuote(rest: string, col: number): { rest: string; col: number } {
  const m = QUOTE.exec(rest);
  if (!m) return { rest, col };
  let next = col + m[0].length;
  let after = norm(rest.slice(m[0].length), next);
  if (after.startsWith(' ')) {
    after = after.slice(1);
    next++;
  }
  return { rest: after, col: next };
}

// Consumes the prefix of every open container that this line continues; `col` is the column `rest` starts at.
function carry(line: string, stack: Container[]): { n: number; rest: string; col: number } {
  let rest = norm(line, 0);
  let col = 0;
  let n = 0;
  for (const c of stack) {
    if (c.kind === 'quote') {
      if (!QUOTE.test(rest)) break;
      ({ rest, col } = eatQuote(rest, col));
    } else if (rest.trim() === '') {
      rest = '';
    } else {
      if (indentOf(rest) < c.width) break;
      rest = rest.slice(c.width);
      col += c.width;
    }
    n++;
  }
  return { n, rest, col };
}

// Opens the containers that start this line; an indented marker is code and opens nothing.
function open(line: string, stack: Container[], start: number): string {
  let rest = line;
  let col = start;
  while (indentOf(rest) < 4 && !BREAK.test(rest)) {
    if (QUOTE.test(rest)) {
      stack.push({ kind: 'quote', width: 0 });
      ({ rest, col } = eatQuote(rest, col));
      continue;
    }
    const item = ITEM.exec(rest);
    if (!item) break;
    const marker = item[0].length;
    const after = norm(rest.slice(marker), col + marker);
    const gap = indentOf(after);
    const blank = after.trim() === '';
    const width = marker + (blank || gap > 4 ? 1 : gap);
    stack.push({ kind: 'list', width });
    rest = (rest.slice(0, marker) + after).slice(width);
    col += width;
  }
  return rest;
}

// A backtick fence cannot have a backtick in its info string, so ```---``` is an inline code span.
function isFenceOpener(m: RegExpExecArray | null): m is RegExpExecArray {
  return m !== null && !(m[2]?.startsWith('`') && m[3]?.includes('`'));
}

// Text that cannot start a new block continues the open paragraph even without its container prefixes.
function isLazy(rest: string): boolean {
  if (rest.trim() === '') return false;
  if (indentOf(rest) >= 4) return true;
  return !(
    BREAK.test(rest) ||
    isFenceOpener(FENCE_OPEN.exec(rest)) ||
    HEADING.test(rest.trim()) ||
    QUOTE.test(rest) ||
    ITEM.test(rest)
  );
}

// Returns the index of the first line after a leading YAML front matter block, or 0 when there is none.
// Only a block that parses without errors to a YAML mapping counts; anything else leaves its `---` to be a rule.
function frontMatterEnd(raw: string[]): number {
  if (raw[0]?.trimEnd() !== '---') return 0;
  const end = raw.findIndex((l, i) => i > 0 && (l.trimEnd() === '---' || l.trimEnd() === '...'));
  if (end < 0) return 0;
  const doc = parseDocument(raw.slice(1, end).join('\n'));
  return doc.errors.length === 0 && isMap(doc.contents) ? end + 1 : 0;
}

// Reads the fenced code that follows line `start`; returns its lines and the index of the last line it used.
function readFence(
  raw: string[],
  start: number,
  stack: Container[],
  indent: number,
  mark: string,
): { code: string[]; last: number } {
  const code: string[] = [];
  let i = start + 1;
  for (; i < raw.length; i++) {
    const { n, rest } = carry(raw[i] ?? '', stack);
    // The container ended, so the fence did too; this line is read again outside it.
    if (n < stack.length) return { code, last: i - 1 };
    const close = FENCE_CLOSE.exec(rest)?.[1];
    if (close?.startsWith(mark.charAt(0)) && close.length >= mark.length) return { code, last: i };
    code.push(rest.slice(Math.min(indent, indentOf(rest))));
  }
  return { code, last: i - 1 };
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let entries: Entry[] = [];
  let code: string[] = [];
  let stack: Container[] = [];
  const flush = (): void => {
    const text = entries.length > 0 ? entries.map((e) => e.orig) : code;
    if (text.length > 0) blocks.push({ kind: 'paragraph', text: text.join(' ') });
    entries = [];
    code = [];
  };
  const raw = source.replace(/\r\n?/g, '\n').split('\n');
  for (let i = frontMatterEnd(raw); i < raw.length; i++) {
    const orig = (raw[i] ?? '').trim();
    const carried = carry(raw[i] ?? '', stack);
    if (carried.n < stack.length) {
      if (entries.length > 0 && isLazy(carried.rest)) {
        entries.push({ orig, text: carried.rest.trim() });
        continue;
      }
      stack = stack.slice(0, carried.n);
    } else if (entries.at(-1)?.text && SETEXT_H2.test(carried.rest)) {
      const text = entries.map((e) => e.text).filter((t) => t !== '').join(' ');
      blocks.push({ kind: 'heading', level: 2, text });
      entries = [];
      continue;
    }
    const rest = open(carried.rest, stack, carried.col);
    const line = rest.trim();
    // Indented code stays apart from paragraph text, so a marker after it is a rule and not a setext underline.
    const indented = line !== '' && indentOf(rest) >= 4;
    if (!indented && code.length > 0) flush();
    if (line === '') {
      // A line of only container markers stays text, as it always has; a truly blank line ends the paragraph.
      if (orig === '') flush();
      else entries.push({ orig, text: '' });
      continue;
    }
    if (indented) {
      if (entries.length > 0) entries.push({ orig, text: line });
      else code.push(orig);
      continue;
    }
    const fence = FENCE_OPEN.exec(rest);
    if (isFenceOpener(fence)) {
      flush();
      const read = readFence(raw, i, stack, fence[1]?.length ?? 0, fence[2] ?? '```');
      blocks.push({ kind: 'code', lines: read.code });
      i = read.last;
      continue;
    }
    if (BREAK.test(rest)) {
      flush();
      blocks.push({ kind: 'thematicBreak' });
      continue;
    }
    const heading = stack.length === 0 ? HEADING.exec(line) : null;
    if (heading?.[1] !== undefined && heading[2] !== undefined) {
      flush();
      blocks.push({ kind: 'heading', level: heading[1].length as HeadingLevel, text: heading[2] });
      continue;
    }
    if (stack.length === 0 && UNESCAPED_PIPE.test(line)) {
      const header = splitRow(line);
      if (isDelimiterRow((raw[i + 1] ?? '').trim(), header.length)) {
        flush();
        const rows: string[][] = [];
        i += 2;
        for (; i < raw.length; i++) {
          const row = (raw[i] ?? '').trim();
          if (!row.includes('|') || HEADING.test(row)) break;
          rows.push(fit(splitRow(row), header.length));
        }
        i--;
        blocks.push({ kind: 'table', header, rows });
        continue;
      }
    }
    entries.push({ orig, text: line });
  }
  flush();
  return blocks;
}

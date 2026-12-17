// A tiny Markdown reader. Today it knows headings, paragraphs, pipe tables and horizontal rules; a new block
// kind adds a member to `Block` and a case in `parseMarkdown`, and `convert.ts` renders it.
import { isYamlMapping } from './frontmatter.ts';

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type Block =
  | { kind: 'heading'; level: HeadingLevel; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'rule' };

const HEADING = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const UNESCAPED_PIPE = /(?:^|[^\\])\|/;
// Three or more of one marker, spaces allowed between them. A list or blockquote prefix is stripped first.
const RULE = /^([-*_])(?:[ \t]*\1){2,}$/;
// One blockquote marker (its space is optional) or one list marker, which needs a space after it.
const CONTAINER = /^(?:(>)[ \t]?|(?:[-*+]|\d{1,9}[.)])[ \t]+)/;
const SETEXT_H2 = /^-+$/;
const FENCE = /^(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^(`{3,}|~{3,})[ \t]*$/;

type Fence = { marker: string; quotes: number };
const DELIMITER_CELL = /^:?-+:?$/;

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

// Strips the blockquote and list markers a line starts with, and counts the blockquote levels.
function splitContainers(line: string): { quotes: number; inner: string } {
  let inner = line;
  let quotes = 0;
  for (let m = CONTAINER.exec(inner); m !== null; m = CONTAINER.exec(inner)) {
    if (m[1] !== undefined) quotes++;
    inner = inner.slice(m[0].length);
  }
  return { quotes, inner };
}

function openFence(inner: string, quotes: number): Fence | null {
  const m = FENCE.exec(inner);
  if (m?.[1] === undefined) return null;
  // A backtick fence's info string cannot hold a backtick, otherwise the line is an inline code span.
  if (m[1].startsWith('`') && (m[2] ?? '').includes('`')) return null;
  return { marker: m[1], quotes };
}

// A closing fence uses the opening character, is at least as long and has nothing after it.
function closesFence(inner: string, fence: Fence): boolean {
  const marker = FENCE_CLOSE.exec(inner)?.[1];
  return marker !== undefined && marker[0] === fence.marker[0] && marker.length >= fence.marker.length;
}

// The length of the backtick run that opens a code span the text never closes, or 0.
function openCodeSpan(text: string): number {
  let i = 0;
  while (i < text.length) {
    if (text[i] === '\\') {
      i += 2;
    } else if (text[i] === '`') {
      const run = /^`+/.exec(text.slice(i))?.[0].length ?? 1;
      const close = new RegExp(`(?<!\`)\`{${run}}(?!\`)`).exec(text.slice(i + run));
      if (close === null) return run;
      i += run + close.index + run;
    } else {
      i++;
    }
  }
  return 0;
}

function isRule(line: string, inner: string): boolean {
  return RULE.test(line) || RULE.test(inner);
}

// Front matter is a `---` first line, a closing `---` or `...`, and a YAML mapping between them.
// Returns the index of the first line after it, or 0 when the file has none.
function frontMatterEnd(lines: string[]): number {
  if (lines[0] !== '---') return 0;
  const end = lines.findIndex((l, i) => i > 0 && (l === '---' || l === '...'));
  if (end === -1) return 0;
  return isYamlMapping(lines.slice(1, end).join('\n')) ? end + 1 : 0;
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  const flush = (): void => {
    if (lines.length > 0) blocks.push({ kind: 'paragraph', text: lines.join(' ') });
    lines = [];
  };
  const raw = source.replace(/\r\n?/g, '\n').split('\n');
  const all = raw.map((l) => l.trim());
  let fence: Fence | null = null;
  // YAML is indentation-sensitive, so front matter is checked on lines that are only right-trimmed.
  for (let i = frontMatterEnd(raw.map((l) => l.trimEnd())); i < all.length; i++) {
    const line = all[i] ?? '';
    if (line === '') {
      if (fence === null) flush();
      continue;
    }
    const { quotes, inner } = splitContainers(line);
    if (fence !== null) {
      // Inside a code fence nothing is a rule, heading or table; leaving the blockquote ends it.
      if (quotes >= fence.quotes) {
        lines.push(line);
        if (closesFence(inner, fence)) {
          fence = null;
          flush();
        }
        continue;
      }
      fence = null;
      flush();
    }
    // Inside an unclosed inline code span a marker is literal text.
    if (lines.length > 0 && openCodeSpan(lines.join(' ')) > 0) {
      lines.push(line);
      continue;
    }
    fence = openFence(inner, quotes);
    if (fence !== null) {
      flush();
      lines.push(line);
      continue;
    }
    // A `---` directly under text is a setext H2, as in CommonMark.
    if (lines.length > 0 && SETEXT_H2.test(line)) {
      const text = lines.join(' ');
      lines = [];
      blocks.push({ kind: 'heading', level: 2, text });
      continue;
    }
    if (isRule(line, inner)) {
      flush();
      blocks.push({ kind: 'rule' });
      continue;
    }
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
    lines.push(line);
  }
  flush();
  return blocks;
}

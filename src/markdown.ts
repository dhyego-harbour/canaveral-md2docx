import { frontMatterEnd } from './frontmatter.ts';

// A tiny Markdown reader. Today it knows headings, paragraphs and pipe tables; a new block kind adds a
// member to `Block` and a case in `parseMarkdown`, and `convert.ts` renders it.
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
const SETEXT_UNDERLINE = /^-+$/;
const FENCE = /^(`{3,}|~{3,})/;
const QUOTE_PREFIX = /^(?:>[ \t]?)+/;
const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/;

// Strips one container prefix, a blockquote marker or a list marker; undefined when there is none.
function stripContainer(line: string): string | undefined {
  const rest = line.startsWith('>') ? line.replace(QUOTE_PREFIX, '') : line.replace(LIST_MARKER, '');
  return rest.length < line.length ? rest.trim() : undefined;
}

// A thematic break on its own, or the only content at any depth of blockquotes and list items.
function isBreak(line: string): boolean {
  for (let rest: string | undefined = line; rest !== undefined; rest = stripContainer(rest)) {
    if (THEMATIC_BREAK.test(rest)) return true;
  }
  return false;
}

// The content of a line once every blockquote and list marker is gone.
function innerContent(line: string): string {
  let rest = line;
  for (let next = stripContainer(rest); next !== undefined; next = stripContainer(rest)) rest = next;
  return rest;
}

function quoteDepth(line: string): number {
  return QUOTE_PREFIX.exec(line)?.[0].match(/>/g)?.length ?? 0;
}

type Fence = { char: string; length: number };

// A backtick fence cannot have a backtick in its info string.
function openingFence(line: string): Fence | undefined {
  const content = innerContent(line);
  const marker = FENCE.exec(content)?.[1];
  if (marker === undefined) return undefined;
  if (marker.startsWith('`') && content.slice(marker.length).includes('`')) return undefined;
  return { char: marker.charAt(0), length: marker.length };
}

function closesFence(line: string, fence: Fence): boolean {
  const rest = line.replace(QUOTE_PREFIX, '').trim();
  return rest.length >= fence.length && [...rest].every((c) => c === fence.char);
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

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  let paragraphDepth = 0;
  const flush = (): void => {
    if (lines.length > 0) blocks.push({ kind: 'paragraph', text: lines.join(' ') });
    lines = [];
  };
  const raw = source.replace(/\r\n?/g, '\n').split('\n');
  const all = raw.map((l) => l.trim());
  for (let i = frontMatterEnd(raw) + 1; i < all.length; i++) {
    const line = all[i] ?? '';
    if (line === '') {
      flush();
      continue;
    }
    const fence = openingFence(line);
    if (fence !== undefined) {
      flush();
      const depth = quoteDepth(line);
      const code: string[] = [];
      for (i++; i < all.length; i++) {
        const inner = all[i] ?? '';
        // A fence inside a blockquote ends with the quote; the unquoted line is read again.
        if (quoteDepth(inner) < depth) {
          i--;
          break;
        }
        if (closesFence(inner, fence)) break;
        code.push((raw[i] ?? '').replace(/^[ \t]*(?:>[ \t]?)*/, ''));
      }
      blocks.push({ kind: 'code', lines: code });
      continue;
    }
    // Setext applies inside a blockquote too, but only to an underline at the paragraph's quote depth.
    const text = line.replace(QUOTE_PREFIX, '');
    if (lines.length > 0 && quoteDepth(line) === paragraphDepth && SETEXT_UNDERLINE.test(text)) {
      blocks.push({ kind: 'heading', level: 2, text: lines.join(' ') });
      lines = [];
      continue;
    }
    if (isBreak(line)) {
      flush();
      blocks.push({ kind: 'thematicBreak' });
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
    if (lines.length === 0) paragraphDepth = quoteDepth(line);
    lines.push(text);
  }
  flush();
  return blocks;
}

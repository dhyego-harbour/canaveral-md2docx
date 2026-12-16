import { isFrontMatter } from './frontmatter.ts';

// A tiny Markdown reader. Today it knows headings, paragraphs and pipe tables; a new block kind adds a
// member to `Block` and a case in `parseMarkdown`, and `convert.ts` renders it.
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type Block =
  | { kind: 'heading'; level: HeadingLevel; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'rule' }
  | { kind: 'code'; lines: string[] };

const RULE = /^([-*_])(?:[ \t]*\1){2,}$/;
const QUOTE_PREFIX = /^(?:>[ \t]*)+/;
const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/;
const FENCE = /^(`{3,}|~{3,})/;
const HEADING = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const UNESCAPED_PIPE = /(?:^|[^\\])\|/;
const DELIMITER_CELL = /^:?-+:?$/;

// A thematic break, also when it is the only content of a blockquote line or a list item.
function isRule(line: string): boolean {
  const text = line.replace(QUOTE_PREFIX, '');
  return RULE.test(text) || RULE.test(text.replace(LIST_MARKER, ''));
}

// A leading `---` block is front matter only when its body is a valid YAML mapping. Returns the index of the
// closing delimiter, or -1.
function frontMatterEnd(lines: string[]): number {
  if (lines[0]?.replace(/^﻿/, '').trimEnd() !== '---') return -1;
  const end = lines.findIndex((l, i) => i > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(l));
  return end > 0 && isFrontMatter(lines.slice(1, end)) ? end : -1;
}

function closesFence(line: string, open: string): boolean {
  return /^[`~]+$/.test(line) && line.length >= open.length && line.startsWith(open[0] ?? '');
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
    const fence = FENCE.exec(line)?.[1];
    if (fence !== undefined) {
      flush();
      const code: string[] = [];
      for (i++; i < all.length && !closesFence(all[i] ?? '', fence); i++) code.push(raw[i] ?? '');
      blocks.push({ kind: 'code', lines: code });
      continue;
    }
    // A `---` right under text is a setext H2; under a list item or quote it is a rule instead.
    if (/^-+$/.test(line) && lines.length > 0 && !lines.some((l) => LIST_MARKER.test(l) || l.startsWith('>'))) {
      blocks.push({ kind: 'heading', level: 2, text: lines.join(' ') });
      lines = [];
      continue;
    }
    if (isRule(line)) {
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

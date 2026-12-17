// A tiny Markdown reader. Today it knows headings, paragraphs, pipe tables, rules and fenced code; a new
// block kind adds a member to `Block` and a case in `parseMarkdown`, and `convert.ts` renders it.
import { parse as parseYaml } from 'yaml';

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type Block =
  | { kind: 'heading'; level: HeadingLevel; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'rule' }
  | { kind: 'code'; lines: string[] };

const RULE = /^(?:-{3,}|\*{3,}|_{3,})$/;
const SETEXT_H2 = /^-+$/;
const CONTAINER = String.raw`(?:>[ \t]?|(?:[-*+]|\d{1,9}[.)])[ \t]+)[ \t]*`;
const PREFIXED_RULE = new RegExp(String.raw`^(?:${CONTAINER})+(?:-{3,}|\*{3,}|_{3,})$`);
const CONTAINER_START = new RegExp(`^${CONTAINER}`);
const CONTAINER_PREFIX = new RegExp(`^(?:${CONTAINER})+`);
const QUOTE_PREFIX = /^(?:>[ \t]?[ \t]*)+/;
// A backtick fence's info string may not contain a backtick, or the line is an inline code span.
const FENCE = /^(?:(`{3,})(?!.*`)|(~{3,}))/;

const HEADING = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const UNESCAPED_PIPE = /(?:^|[^\\])\|/;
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

// Rules also count inside a blockquote or list item (`> ---`, `- ---`), rendered the same way.
function isRule(line: string): boolean {
  return RULE.test(line) || PREFIXED_RULE.test(line);
}

// Index of the line closing a leading front matter block, or -1 when the file has none. The block counts
// only if everything between the delimiters parses as a YAML mapping; otherwise the opening `---` stays an
// ordinary rule or setext marker.
function frontMatterEnd(lines: string[]): number {
  if (lines[0]?.trimEnd() !== '---') return -1;
  // Delimiters sit at the document boundary: an indented `---` belongs to a YAML block scalar.
  const end = lines.findIndex((l, i) => i > 0 && (l.trimEnd() === '---' || l.trimEnd() === '...'));
  if (end < 0) return -1;
  try {
    const data: unknown = parseYaml(lines.slice(1, end).join('\n'));
    const isMapping = typeof data === 'object' && data !== null && !Array.isArray(data);
    return isMapping ? end : -1;
  } catch {
    return -1;
  }
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  const flush = (): void => {
    if (lines.length > 0) blocks.push({ kind: 'paragraph', text: lines.join(' ') });
    lines = [];
  };
  const raw = source.replace(/^﻿/, '').replace(/\r\n?/g, '\n').split('\n');
  const all = raw.map((l) => l.trim());
  for (let i = frontMatterEnd(raw) + 1; i < all.length; i++) {
    const line = all[i] ?? '';
    if (line === '') {
      flush();
      continue;
    }
    const fenceMatch = FENCE.exec(line.replace(CONTAINER_PREFIX, ''));
    const fence = fenceMatch?.[1] ?? fenceMatch?.[2];
    if (fence !== undefined) {
      flush();
      const quoted = QUOTE_PREFIX.test(line);
      const closing = new RegExp(`^${fence[0]}{${fence.length},}$`);
      const code: string[] = [];
      for (i++; i < all.length; i++) {
        if (closing.test((all[i] ?? '').replace(QUOTE_PREFIX, ''))) break;
        const text = raw[i] ?? '';
        code.push(quoted ? text.replace(/^[ \t]*(?:>[ \t]?)+/, '') : text);
      }
      blocks.push({ kind: 'code', lines: code });
      continue;
    }
    // Setext only applies to plain paragraph text, never to list or blockquote lines.
    if (lines.length > 0 && SETEXT_H2.test(line) && !lines.some((l) => CONTAINER_START.test(l))) {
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

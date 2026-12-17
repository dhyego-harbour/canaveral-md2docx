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
const CONTAINER_PREFIX = /^(?:(?:>|[-*+]|\d{1,9}[.)])[ \t]+)+/;
const SETEXT_H2 = /^-+$/;
const FENCE = /^(```|~~~)/;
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

function isRule(line: string): boolean {
  return RULE.test(line) || RULE.test(line.replace(CONTAINER_PREFIX, ''));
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
  let fence: string | null = null;
  // YAML is indentation-sensitive, so front matter is checked on lines that are only right-trimmed.
  for (let i = frontMatterEnd(raw.map((l) => l.trimEnd())); i < all.length; i++) {
    const line = all[i] ?? '';
    if (line === '') {
      flush();
      continue;
    }
    const opener = FENCE.exec(line)?.[1];
    if (fence !== null || opener !== undefined) {
      // Inside a code fence nothing is a rule, heading or table.
      if (fence === null) fence = opener ?? null;
      else if (line.startsWith(fence)) fence = null;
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

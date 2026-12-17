import { parse as parseYaml } from 'yaml';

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
const BREAK = /^([-*_])(?:[ \t]*\1){2,}$/;
const SETEXT_H2 = /^-+$/;
const FENCE = /^(```|~~~)/;
// Blockquote and list markers, so a rule inside a quote or list item renders like any other rule.
const CONTAINER_PREFIX = /^(?:>[ \t]?|[-*+][ \t]+|\d{1,9}[.)][ \t]+)+/;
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

function isThematicBreak(line: string): boolean {
  return BREAK.test(line) || BREAK.test(line.replace(CONTAINER_PREFIX, ''));
}

// Returns the index of the first line after a leading YAML front matter block, or 0 when there is none.
// Only a block that parses as a YAML mapping counts; anything else leaves its `---` to be a rule.
function frontMatterEnd(raw: string[]): number {
  if (raw[0]?.trimEnd() !== '---') return 0;
  const end = raw.findIndex((l, i) => i > 0 && (l.trimEnd() === '---' || l.trimEnd() === '...'));
  if (end < 0) return 0;
  try {
    const data: unknown = parseYaml(raw.slice(1, end).join('\n'));
    const isMapping = typeof data === 'object' && data !== null && !Array.isArray(data);
    return isMapping ? end + 1 : 0;
  } catch {
    return 0;
  }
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
  for (let i = frontMatterEnd(raw); i < all.length; i++) {
    const line = all[i] ?? '';
    if (FENCE.test(line)) {
      flush();
      const code: string[] = [];
      for (i++; i < all.length && !all[i]?.startsWith(line.slice(0, 3)); i++) code.push(raw[i] ?? '');
      blocks.push({ kind: 'code', lines: code });
      continue;
    }
    // A pipe line followed by dashes is a failed table delimiter row, which stays paragraph text.
    const tableish = lines.some((l) => l.includes('|')) && SETEXT_H2.test(line);
    if (lines.length > 0 && !tableish && SETEXT_H2.test(line)) {
      blocks.push({ kind: 'heading', level: 2, text: lines.join(' ') });
      lines = [];
      continue;
    }
    if (!tableish && isThematicBreak(line)) {
      flush();
      blocks.push({ kind: 'thematicBreak' });
      continue;
    }
    if (line === '') {
      flush();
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

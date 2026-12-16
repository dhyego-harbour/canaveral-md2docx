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
const FENCE = /^(```|~~~)/;
const SETEXT_H1 = /^=+$/;
const SETEXT_H2 = /^-+$/;
const QUOTE_OR_LIST_PREFIX = /^(?:>[ \t]?|(?:[-+*]|\d{1,9}[.)])[ \t]+)+/;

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

// A rule on its own line, or one nested in a blockquote or list item (`> ---`, `- ***`).
function isThematicBreak(line: string): boolean {
  if (THEMATIC_BREAK.test(line)) return true;
  const nested = line.replace(QUOTE_OR_LIST_PREFIX, '');
  return nested !== line && THEMATIC_BREAK.test(nested);
}

// YAML front matter is `---` on the first line up to the next `---`; returns the index after it.
function frontMatterEnd(all: string[]): number {
  if (all[0] !== '---') return 0;
  const close = all.indexOf('---', 1);
  return close === -1 ? 0 : close + 1;
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  const flush = (): void => {
    if (lines.length > 0) blocks.push({ kind: 'paragraph', text: lines.join(' ') });
    lines = [];
  };
  const all = source.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim());
  for (let i = frontMatterEnd(all); i < all.length; i++) {
    const line = all[i] ?? '';
    if (line === '') {
      flush();
      continue;
    }
    if (FENCE.test(line)) {
      flush();
      const code: string[] = [];
      for (i++; i < all.length && !FENCE.test(all[i] ?? ''); i++) code.push(all[i] ?? '');
      blocks.push({ kind: 'code', lines: code });
      continue;
    }
    if (lines.length > 0 && (SETEXT_H1.test(line) || SETEXT_H2.test(line))) {
      blocks.push({ kind: 'heading', level: SETEXT_H1.test(line) ? 1 : 2, text: lines.join(' ') });
      lines = [];
      continue;
    }
    if (isThematicBreak(line)) {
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
    lines.push(line);
  }
  flush();
  return blocks;
}

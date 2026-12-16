// A tiny Markdown reader. Today it knows headings and paragraphs; a new block kind (a table) adds a
// member to `Block` and a case in `parseMarkdown`, and `convert.ts` renders it.
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type Block =
  | { kind: 'heading'; level: HeadingLevel; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] };

const HEADING = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const DELIMITER_CELL = /^:?-+:?$/;

// Splits a pipe row into trimmed cells. Outer pipes are optional and `\|` is a literal pipe.
export function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let trailingPipe = false;
  for (let i = 0; i < line.length; i++) {
    const char = line.charAt(i);
    trailingPipe = false;
    if (char === '\\' && line.charAt(i + 1) === '|') {
      cell += '|';
      i++;
    } else if (char === '|') {
      cells.push(cell);
      cell = '';
      trailingPipe = true;
    } else {
      cell += char;
    }
  }
  if (!trailingPipe) cells.push(cell);
  if (line.startsWith('|')) cells.shift();
  return cells.map((c) => c.trim());
}

// An escaped pipe is cell text, so only a bare pipe can mark a line as a table row.
function hasBarePipe(line: string): boolean {
  return line.replaceAll('\\|', '').includes('|');
}

function isDelimiterRow(line: string, columns: number): boolean {
  const cells = splitRow(line);
  return cells.length === columns && cells.every((c) => DELIMITER_CELL.test(c));
}

// A table is a pipe row, a delimiter row with the same cell count, then body rows up to the first line
// that is blank, a heading or has no bare pipe. Returns the table and the index of the first line after it.
export function parseTable(lines: string[], start: number): { block: Block; next: number } | undefined {
  const head = lines[start];
  const delimiter = lines[start + 1];
  if (head === undefined || delimiter === undefined || !hasBarePipe(head)) return undefined;
  const header = splitRow(head);
  if (header.length === 0 || !isDelimiterRow(delimiter, header.length)) return undefined;
  const rows: string[][] = [];
  let next = start + 2;
  for (let line = lines[next]; line !== undefined && line !== '' && !HEADING.test(line) && hasBarePipe(line); line = lines[++next]) {
    const cells = splitRow(line);
    rows.push(header.map((_, i) => cells[i] ?? ''));
  }
  return { block: { kind: 'table', header, rows }, next };
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  const flush = (): void => {
    if (lines.length > 0) blocks.push({ kind: 'paragraph', text: lines.join(' ') });
    lines = [];
  };
  const all = source
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((raw) => raw.trim());
  for (let index = 0; index < all.length; index++) {
    const line = all[index] ?? '';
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
    const table = parseTable(all, index);
    if (table) {
      flush();
      blocks.push(table.block);
      index = table.next - 1;
      continue;
    }
    lines.push(line);
  }
  flush();
  return blocks;
}

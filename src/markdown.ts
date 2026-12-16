// A tiny Markdown reader. Today it knows headings, paragraphs and pipe tables; a new block kind adds a
// member to `Block` and a case in `parseMarkdown`, and `convert.ts` renders it.
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type TableBlock = { kind: 'table'; header: string[]; rows: string[][] };

export type Block =
  | { kind: 'heading'; level: HeadingLevel; text: string }
  | { kind: 'paragraph'; text: string }
  | TableBlock;

const HEADING = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const DELIMITER_CELL = /^:?-+:?$/;

// Splits one trimmed table line into trimmed cells. `\|` is a literal pipe; outer pipes are optional.
export function splitRow(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let closedByPipe = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    closedByPipe = false;
    if (ch === '\\' && line[i + 1] === '|') {
      current += '|';
      i++;
    } else if (ch === '|') {
      cells.push(current);
      current = '';
      closedByPipe = true;
    } else {
      current += ch;
    }
  }
  if (!closedByPipe) cells.push(current);
  if (line.startsWith('|')) cells.shift();
  return cells.map((cell) => cell.trim());
}

function isDelimiterRow(line: string, columns: number): boolean {
  const cells = splitRow(line);
  return columns > 0 && cells.length === columns && cells.every((cell) => DELIMITER_CELL.test(cell));
}

// Reads a table whose header is `lines[start]` (lines are already trimmed). Returns the block and the index
// of the first line after it, or undefined when the header is not followed by a valid delimiter row.
export function parseTable(lines: string[], start: number): { block: TableBlock; next: number } | undefined {
  const head = lines[start];
  const delimiter = lines[start + 1];
  if (head === undefined || delimiter === undefined || !head.includes('|')) return undefined;
  const header = splitRow(head);
  if (!isDelimiterRow(delimiter, header.length)) return undefined;
  const rows: string[][] = [];
  let next = start + 2;
  for (let line = lines[next]; line !== undefined && line !== '' && !HEADING.test(line); line = lines[++next]) {
    const cells = splitRow(line).slice(0, header.length);
    while (cells.length < header.length) cells.push('');
    rows.push(cells);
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
  for (let i = 0; i < all.length; i++) {
    const line = all[i] ?? '';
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
    const table = parseTable(all, i);
    if (table !== undefined) {
      flush();
      blocks.push(table.block);
      i = table.next - 1;
      continue;
    }
    lines.push(line);
  }
  flush();
  return blocks;
}

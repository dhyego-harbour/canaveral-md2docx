// A tiny Markdown reader. It knows headings, paragraphs and pipe tables; a new block kind adds a
// member to `Block` and a case in `parseMarkdown`, and `convert.ts` renders it.
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type Block =
  | { kind: 'heading'; level: HeadingLevel; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] };

const HEADING = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const DELIMITER_CELL = /^:?-+:?$/;

// Splits a pipe row into trimmed cells; outer pipes are optional and `\|` is a literal pipe.
export function splitRow(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let afterSeparator = false;
  for (let i = line.startsWith('|') ? 1 : 0; i < line.length; i++) {
    const ch = line[i];
    afterSeparator = false;
    if (ch === '\\' && line[i + 1] === '|') {
      current += '|';
      i++;
    } else if (ch === '|') {
      cells.push(current);
      current = '';
      afterSeparator = true;
    } else {
      current += ch;
    }
  }
  // A trailing unescaped pipe closes the last cell instead of opening an empty one.
  if (!afterSeparator || current !== '') cells.push(current);
  return cells.map((cell) => cell.trim());
}

function hasUnescapedPipe(line: string): boolean {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '\\' && line[i + 1] === '|') i++;
    else if (line[i] === '|') return true;
  }
  return false;
}

function isDelimiterRow(cells: string[]): boolean {
  return cells.length > 0 && cells.every((cell) => DELIMITER_CELL.test(cell));
}

// A table is a pipe row directly followed by a delimiter row with the same cell count, then body rows
// up to a blank line, heading, block quote or any line without an unescaped pipe.
export function parseTable(lines: string[], start: number): { block: Block; next: number } | undefined {
  const headerLine = lines[start]?.trim();
  const delimiter = lines[start + 1]?.trim();
  if (headerLine === undefined || delimiter === undefined || !hasUnescapedPipe(headerLine)) return undefined;
  const header = splitRow(headerLine);
  const delimiterCells = splitRow(delimiter);
  if (!isDelimiterRow(delimiterCells) || delimiterCells.length !== header.length) return undefined;
  const rows: string[][] = [];
  let next = start + 2;
  for (; next < lines.length; next++) {
    const line = lines[next]?.trim();
    if (line === undefined || line === '' || HEADING.test(line)) break;
    if (line.startsWith('>') || !hasUnescapedPipe(line)) break;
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
  const all = source.replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < all.length; i++) {
    const line = (all[i] ?? '').trim();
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

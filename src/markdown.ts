// A tiny Markdown reader. Today it knows headings and paragraphs; a new block kind (a table) adds a
// member to `Block` and a case in `parseMarkdown`, and `convert.ts` renders it.
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type Block =
  | { kind: 'heading'; level: HeadingLevel; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] };

const HEADING = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;

// Splits a pipe row into trimmed cells. Outer pipes are optional and `\|` is a literal pipe.
export function splitTableRow(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '\\' && line[i + 1] === '|') {
      cell += '|';
      i++;
    } else if (char === '|') {
      cells.push(cell);
      cell = '';
    } else {
      cell += char;
    }
  }
  cells.push(cell);
  if (line.startsWith('|')) cells.shift();
  if (line.endsWith('|') && !line.endsWith('\\|')) cells.pop();
  return cells.map((c) => c.trim());
}

// Lines that start another block and so end a table: headings, block quotes, fences, rules, list items.
const BLOCK_START = /^(?:#{1,6}[ \t]|>|```|~~~|([-*_])(?:[ \t]*\1){2,}[ \t]*$|[-*+][ \t]|\d{1,9}[.)][ \t])/;

const DELIMITER_CELL = /^:?-+:?$/;

function isDelimiterRow(line: string, columns: number): boolean {
  const cells = splitTableRow(line);
  return cells.length === columns && cells.every((c) => DELIMITER_CELL.test(c));
}

// Pads short rows with empty cells and drops extra ones, like GitHub.
function fitRow(cells: string[], columns: number): string[] {
  return Array.from({ length: columns }, (_, i) => cells[i] ?? '');
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  const flush = (): void => {
    if (lines.length > 0) blocks.push({ kind: 'paragraph', text: lines.join(' ') });
    lines = [];
  };
  const all = source.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trim());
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
    const header = line.includes('|') ? splitTableRow(line) : [];
    if (header.length > 0 && isDelimiterRow(all[i + 1] ?? '', header.length)) {
      flush();
      const rows: string[][] = [];
      i += 2;
      while (i < all.length && (all[i] ?? '') !== '' && !BLOCK_START.test(all[i] ?? '')) {
        rows.push(fitRow(splitTableRow(all[i] ?? ''), header.length));
        i++;
      }
      i--;
      blocks.push({ kind: 'table', header, rows });
      continue;
    }
    lines.push(line);
  }
  flush();
  return blocks;
}

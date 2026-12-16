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
const QUOTED_KEY = /^(?:"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')[ \t]*:(?:[ \t]|$)/;
const YAML_INDICATOR = /^[-?:,[\]{}#&*!|>'"%@`]/;

// A thematic break on its own, in a blockquote, or as the only content of a list item.
function isBreak(line: string): boolean {
  let rest = line.replace(QUOTE_PREFIX, '');
  if (THEMATIC_BREAK.test(rest)) return true;
  rest = rest.replace(LIST_MARKER, '');
  return THEMATIC_BREAK.test(rest);
}

function isMappingKey(line: string): boolean {
  if (QUOTED_KEY.test(line)) return true;
  if (YAML_INDICATOR.test(line)) return false;
  return /(?::[ \t]|:$)/.test(line);
}

// Front matter is a leading `---` block whose whole content is a YAML mapping. Returns the index of the
// closing delimiter, or -1 when the block is not front matter (the delimiters are then rules or a setext H2).
function frontMatterEnd(raw: string[]): number {
  if (raw[0]?.trimEnd() !== '---') return -1;
  let keys = 0;
  for (let i = 1; i < raw.length; i++) {
    const line = raw[i] ?? '';
    const trimmed = line.trim();
    if (line.trimEnd() === '---' || line.trimEnd() === '...') return keys > 0 ? i : -1;
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    if (/^[ \t]/.test(line)) {
      if (keys === 0) return -1;
      continue;
    }
    if (!isMappingKey(trimmed)) return -1;
    keys++;
  }
  return -1;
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
    const fence = FENCE.exec(line);
    if (fence?.[1] !== undefined) {
      flush();
      const marker = fence[1];
      const code: string[] = [];
      for (i++; i < all.length; i++) {
        const inner = all[i] ?? '';
        if (inner.startsWith(marker) && inner.replace(/^[`~]+/, '') === '') break;
        code.push(raw[i] ?? '');
      }
      blocks.push({ kind: 'code', lines: code });
      continue;
    }
    if (lines.length > 0 && SETEXT_UNDERLINE.test(line)) {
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
    lines.push(line);
  }
  flush();
  return blocks;
}

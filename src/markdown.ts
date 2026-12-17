// A tiny Markdown reader. Today it knows headings, paragraphs, pipe tables, code fences and thematic
// breaks; a new block kind adds a member to `Block` and a case in `parseMarkdown`, and `convert.ts`
// renders it.
import { isMap, parseDocument } from 'yaml';

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type Block =
  | { kind: 'heading'; level: HeadingLevel; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'code'; lines: string[] }
  | { kind: 'thematicBreak' };

const THEMATIC_BREAK = /^([-*_])(?:[ \t]*\1){2,}$/;
const SETEXT_H2 = /^-+$/;
const FENCE = /^(`{3,}|~{3,})(.*)$/;
const QUOTE_PREFIX = /^(?:>[ \t]*)+/;
const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])[ \t]+/;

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

// Whether a line opens a list item. Mid-paragraph, only bullets and ordered lists starting at 1 can
// interrupt; `2. text` there is a plain continuation line.
function startsListItem(line: string, first: boolean): boolean {
  const marker = LIST_MARKER.exec(line)?.[0];
  if (marker === undefined) return false;
  return first || /^[-*+]/.test(marker) || /^0{0,8}1[.)]/.test(marker);
}

// A rule on its own line, or the only content of a blockquote or list item.
function isRule(line: string): boolean {
  if (THEMATIC_BREAK.test(line)) return true;
  const inner = line.replace(QUOTE_PREFIX, '').replace(LIST_MARKER, '');
  return inner !== line && THEMATIC_BREAK.test(inner);
}

// Returns the index after a leading front matter block, or 0. The whole block must parse as a YAML
// mapping; anything else leaves the opening `---` to be read as a rule or setext marker.
function frontMatterEnd(lines: string[]): number {
  if (lines[0]?.trimEnd() !== '---') return 0;
  const end = lines.findIndex((l, i) => i > 0 && (l.trimEnd() === '---' || l.trimEnd() === '...'));
  if (end < 0) return 0;
  const doc = parseDocument(lines.slice(1, end).join('\n'));
  return doc.errors.length === 0 && isMap(doc.contents) ? end + 1 : 0;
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
  // Front matter is parsed from the raw lines: YAML indentation is significant.
  for (let i = frontMatterEnd(raw); i < all.length; i++) {
    const line = all[i] ?? '';
    const opener = FENCE.exec(line);
    const fence = opener?.[1];
    if (fence !== undefined && !(fence.startsWith('`') && opener?.[2]?.includes('`'))) {
      flush();
      const body: string[] = [];
      for (i++; i < all.length; i++) {
        const l = all[i] ?? '';
        if (l.length >= fence.length && l.split(fence[0] ?? '').join('') === '') break;
        body.push(raw[i] ?? '');
      }
      blocks.push({ kind: 'code', lines: body });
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
    // A quote or list line is its own block, so the underline after it is a rule, not a setext marker.
    const plain = lines.every((l, n) => !l.startsWith('>') && !startsListItem(l, n === 0));
    if (SETEXT_H2.test(line) && lines.length > 0 && plain) {
      blocks.push({ kind: 'heading', level: 2, text: lines.join(' ') });
      lines = [];
      continue;
    }
    if (isRule(line)) {
      flush();
      blocks.push({ kind: 'thematicBreak' });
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

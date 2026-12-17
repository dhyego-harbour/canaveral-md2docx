// A tiny Markdown reader. Today it knows headings, paragraphs and pipe tables; a new block kind adds a
// member to `Block` and a case in `parseMarkdown`, and `convert.ts` renders it.
import { parse as parseYaml } from 'yaml';

export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type Block =
  | { kind: 'heading'; level: HeadingLevel; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'rule' }
  | { kind: 'code'; lines: string[] }
  | { kind: 'table'; header: string[]; rows: string[][] };

const HEADING = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const THEMATIC_BREAK = /^([-*_])(?:[ \t]*\1){2,}$/;
const FENCE = /^(`{3,}|~{3,})/;
const FENCE_CLOSE = /^(?:`{3,}|~{3,})$/;
const CONTAINER_PREFIX = /^(?:>[ \t]?|(?:[-*+]|\d{1,9}[.)])[ \t]+)/;
const LIST_ITEM = /^(?:[-*+]|\d{1,9}[.)])[ \t]+\S/;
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

// A rule may sit inside a blockquote or list item, so container markers are peeled off first.
function isThematicBreak(line: string): boolean {
  let rest = line;
  for (;;) {
    if (THEMATIC_BREAK.test(rest)) return true;
    const marker = CONTAINER_PREFIX.exec(rest);
    if (!marker) return false;
    rest = rest.slice(marker[0].length).trim();
  }
}

// A line such as `>` or `> >` has only quote markers, so it ends the paragraph like a blank line.
function isBlankInContainer(line: string): boolean {
  let rest = line;
  while (rest.startsWith('>')) rest = rest.slice(1).trim();
  return rest === '';
}

// Index of the closing delimiter when a leading `---` block is a valid YAML mapping, else -1.
function frontMatterEnd(all: string[]): number {
  if (all[0] !== '---') return -1;
  const end = all.findIndex((l, i) => i > 0 && (l === '---' || l === '...'));
  if (end < 0) return -1;
  try {
    const data: unknown = parseYaml(all.slice(1, end).join('\n'));
    return typeof data === 'object' && data !== null && !Array.isArray(data) ? end : -1;
  } catch {
    return -1;
  }
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  let itemStart = -1; // index in `lines` of the latest list item, -1 when none
  const flush = (): void => {
    if (lines.length > 0) blocks.push({ kind: 'paragraph', text: lines.join(' ') });
    lines = [];
    itemStart = -1;
  };
  const raw = source.replace(/\r\n?/g, '\n').split('\n');
  const all = raw.map((l) => l.trim());
  for (let i = frontMatterEnd(all) + 1; i < all.length; i++) {
    const line = all[i] ?? '';
    const fence = FENCE.exec(line)?.[1];
    if (fence !== undefined) {
      flush();
      const code: string[] = [];
      for (i++; i < all.length; i++) {
        const current = all[i] ?? '';
        if (FENCE_CLOSE.test(current) && current.startsWith(fence)) break;
        code.push(raw[i] ?? '');
      }
      blocks.push({ kind: 'code', lines: code });
      continue;
    }
    if (line === '' || (line.startsWith('>') && isBlankInContainer(line))) {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading?.[1] !== undefined && heading[2] !== undefined) {
      flush();
      blocks.push({ kind: 'heading', level: heading[1].length as HeadingLevel, text: heading[2] });
      continue;
    }
    // Under a list item, an underline indented less than two spaces is a rule outside the list.
    const indent = /^ */.exec(raw[i] ?? '')?.[0].length ?? 0;
    if (/^-+$/.test(line) && lines.length > 0 && !(itemStart >= 0 && indent < 2)) {
      // CommonMark: a dash line directly under text is a setext H2, not a rule.
      if (itemStart > 0) {
        blocks.push({ kind: 'paragraph', text: lines.slice(0, itemStart).join(' ') });
        lines = lines.slice(itemStart);
      }
      const text = lines.join(' ');
      lines = [];
      itemStart = -1;
      blocks.push({ kind: 'heading', level: 2, text });
      continue;
    }
    if (isThematicBreak(line)) {
      flush();
      blocks.push({ kind: 'rule' });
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
    // Remember where the item starts so a later underline only affects that item.
    if (LIST_ITEM.test(line)) itemStart = lines.length;
    lines.push(line);
  }
  flush();
  return blocks;
}

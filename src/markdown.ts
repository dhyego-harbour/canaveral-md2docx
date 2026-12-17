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
const FENCE = /^(`{3,}|~{3,})(.*)$/;
const FENCE_CLOSE = /^(?:`{3,}|~{3,})$/;
const LIST_MARKER = /^(?:[-*+]|\d{1,9}[.)])(?=[ \t]|$)/;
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

interface Peeled {
  quotes: number; // blockquote markers peeled
  col: number; // CommonMark column where `rest` starts (a tab advances to the next stop of four)
  base: number; // column where the innermost container's content starts
  item: number; // content column of the last list marker peeled, -1 when none
  rest: string;
}

// Peels blockquote markers (and, with `lists`, list markers) until a thematic break or other content shows.
function peel(line: string, lists: boolean, maxQuotes = Infinity): Peeled {
  let pos = 0;
  let col = 0;
  let base = 0;
  let item = -1;
  let quotes = 0;
  const skip = (): void => {
    while (line[pos] === ' ' || line[pos] === '\t') col += line[pos++] === ' ' ? 1 : 4 - (col % 4);
  };
  for (;;) {
    skip();
    const rest = line.slice(pos);
    const done = { quotes, col, base, item, rest };
    if (col - base >= 4 || (lists && THEMATIC_BREAK.test(rest.trimEnd()))) return done;
    if (rest.startsWith('>') && quotes < maxQuotes) {
      quotes++;
      pos++;
      col++;
      if (line[pos] === ' ') {
        pos++;
        col++;
      }
      base = col;
      continue;
    }
    const marker = lists ? LIST_MARKER.exec(rest) : null;
    if (!marker) return done;
    pos += marker[0].length;
    col += marker[0].length;
    const before = col;
    skip();
    // A blank item or one followed by indented code has its content one column after the marker.
    if (pos >= line.length || col - before >= 5) col = before + 1;
    item = base = col;
  }
}

// A line such as `>` or `> >` has only quote markers, so it ends the paragraph like a blank line.
function isBlankInContainer(line: string): boolean {
  let rest = line;
  while (rest.startsWith('>')) rest = rest.slice(1).trim();
  return rest === '';
}

// Index of the closing delimiter when a leading `---` block is a valid YAML mapping, else -1. The YAML is
// parsed as written, since its indentation is significant.
function frontMatterEnd(raw: string[]): number {
  if (raw[0]?.trimEnd() !== '---') return -1;
  const end = raw.findIndex((l, i) => i > 0 && (l.trimEnd() === '---' || l.trimEnd() === '...'));
  if (end < 0) return -1;
  try {
    const data: unknown = parseYaml(raw.slice(1, end).join('\n'));
    return typeof data === 'object' && data !== null && !Array.isArray(data) ? end : -1;
  } catch {
    return -1;
  }
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  let itemStart = -1; // index in `lines` of the latest list item, -1 when none
  let itemContent = 0; // column where that item's content starts
  let listCol = -1; // content column of the enclosing list item, kept across blank lines
  let listQuotes = 0; // blockquote depth of that list
  let codeEnd = -1; // index of the latest indented code line
  let paraQuotes = 0; // blockquote depth of the open paragraph
  const flush = (): void => {
    if (lines.length > 0) blocks.push({ kind: 'paragraph', text: lines.join(' ') });
    lines = [];
    itemStart = -1;
  };
  // A line continuing the open list item is measured from the item's content column.
  const baseOf = (p: Peeled): number =>
    listCol >= 0 && p.item < 0 && p.quotes === listQuotes && p.col >= listCol ? listCol : p.base;
  const raw = source.replace(/\r\n?/g, '\n').split('\n');
  const all = raw.map((l) => l.trim());
  for (let i = frontMatterEnd(raw) + 1; i < all.length; i++) {
    const line = all[i] ?? '';
    const p = peel(raw[i] ?? '', true);
    if (line !== '' && !isBlankInContainer(line)) {
      if (p.item >= 0) {
        listCol = p.item;
        listQuotes = p.quotes;
      } else if (listCol >= 0 && (p.quotes !== listQuotes || p.col < listCol)) {
        // Text can lazily continue the item's paragraph; anything else ends the list.
        const text = p.rest.trimEnd();
        const lazy = lines.length > 0 && !THEMATIC_BREAK.test(text) && !FENCE.test(text) && !HEADING.test(line);
        if (!lazy) listCol = -1;
      }
    }
    const indented = p.col - baseOf(p) >= 4; // CommonMark indented code: no fence or rule here
    const open = indented ? null : FENCE.exec(p.rest.trimEnd());
    const fence = open?.[1];
    if (fence !== undefined && !(fence.startsWith('`') && open?.[2]?.includes('`'))) {
      flush();
      const code: string[] = [];
      const content = Math.max(p.item, baseOf(p));
      for (i++; i < all.length; i++) {
        const c = peel(raw[i] ?? '', false, p.quotes); // only the fence's own quote markers belong to it
        const lead = c.col - c.base;
        const need = Math.max(0, content - c.base);
        const text = c.rest.trim();
        if (c.quotes < p.quotes || (text !== '' && lead < need)) {
          i--; // the container ended, so the fence closes implicitly
          break;
        }
        if (lead - need < 4 && FENCE_CLOSE.test(text) && text.startsWith(fence)) break;
        code.push(p.quotes === 0 && need === 0 ? (raw[i] ?? '') : ' '.repeat(Math.max(0, lead - need)) + c.rest);
      }
      blocks.push({ kind: 'code', lines: code });
      continue;
    }
    if (line === '' || (line.startsWith('>') && isBlankInContainer(line))) {
      flush();
      continue;
    }
    // A deeper quote opens a new blockquote, which interrupts the paragraph above.
    if (lines.length > 0 && p.quotes > paraQuotes) flush();
    if (indented && lines.length === 0) {
      // Indented code, kept apart so a following dash line is a rule rather than a setext underline.
      const text = ' '.repeat(Math.max(0, p.col - baseOf(p) - 4)) + p.rest.trimEnd();
      const last = blocks[blocks.length - 1];
      if (codeEnd === i - 1 && last?.kind === 'code') last.lines.push(text);
      else blocks.push({ kind: 'code', lines: [text] });
      codeEnd = i;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading?.[1] !== undefined && heading[2] !== undefined) {
      flush();
      blocks.push({ kind: 'heading', level: heading[1].length as HeadingLevel, text: heading[2] });
      continue;
    }
    // A dash line is a setext underline only in the same container as the text and, under a list item,
    // only when indented to the item's content column; otherwise it is a rule outside.
    const u = peel(raw[i] ?? '', false);
    if (
      lines.length > 0 &&
      /^-+$/.test(u.rest.trimEnd()) &&
      u.quotes === paraQuotes &&
      u.col - baseOf(u) < 4 &&
      !(itemStart >= 0 && u.col < itemContent)
    ) {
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
    if (!indented && THEMATIC_BREAK.test(p.rest.trimEnd())) {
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
    if (lines.length === 0) {
      paraQuotes = p.quotes;
      // A paragraph continuing an open list item after a blank line still belongs to that item.
      if (p.item < 0 && listCol >= 0 && p.quotes === listQuotes && p.col >= listCol) {
        itemStart = 0;
        itemContent = listCol;
      }
    }
    if (p.item >= 0 && p.rest.trim() !== '') {
      itemStart = lines.length;
      itemContent = p.item;
    }
    lines.push(line);
  }
  flush();
  return blocks;
}

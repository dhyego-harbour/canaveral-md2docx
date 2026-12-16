import { isFrontMatter } from './frontmatter.ts';

// A tiny Markdown reader. Today it knows headings, paragraphs and pipe tables; a new block kind adds a
// member to `Block` and a case in `parseMarkdown`, and `convert.ts` renders it.
export type HeadingLevel = 1 | 2 | 3 | 4 | 5 | 6;

export type Block =
  | { kind: 'heading'; level: HeadingLevel; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'table'; header: string[]; rows: string[][] }
  | { kind: 'rule' }
  | { kind: 'code'; lines: string[] };

const RULE = /^([-*_])(?:[ \t]*\1){2,}$/;
const QUOTE = /^>[ ]?/;
const LIST_ITEM = /^(?:[-*+]|\d{1,9}[.)])(?: {1,4}(?=\S)| (?= {4,}\S))/;
const FENCE = /^(`{3,}|~{3,})(.*)$/;
const HEADING = /^(#{1,6})[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
const UNESCAPED_PIPE = /(?:^|[^\\])\|/;
const DELIMITER_CELL = /^:?-+:?$/;

// A line with its blockquote and list item prefixes resolved, in whatever order they nest. `indent` and `text`
// describe what is left; `offset` is how far a list item's content is indented.
interface Prefix {
  quotes: number;
  markers: number;
  offset: number;
  indent: number;
  text: string;
}

function split(line: string): Prefix {
  let rest = line.replace(/^[ \t]+/, (m) => m.replace(/\t/g, '    '));
  let quotes = 0;
  let markers = 0;
  let offset = 0;
  for (;;) {
    const lead = /^ */.exec(rest)?.[0].length ?? 0;
    const body = rest.slice(lead);
    if (lead >= 4 || RULE.test(body.trimEnd())) break;
    const found = QUOTE.exec(body) ?? LIST_ITEM.exec(body);
    if (found === null) break;
    if (found[0].startsWith('>')) quotes++;
    else {
      markers++;
      offset += lead + found[0].length;
    }
    rest = body.slice(found[0].length);
  }
  return { quotes, markers, offset, indent: rest.length - rest.trimStart().length, text: rest.trim() };
}

// A `---` line underlines the paragraph above it only inside the same containers; under a list item at column
// zero or in another item it is a rule instead.
function underlines(para: Prefix, line: Prefix): boolean {
  if (line.quotes !== para.quotes || line.markers !== 0) return false;
  return para.markers === 0 || line.indent >= para.offset;
}

// The fence string when `text` opens a fenced code block (a backtick fence has no backtick in its info string).
function fenceOf(text: string): string | undefined {
  const match = FENCE.exec(text);
  if (match?.[1] === undefined) return undefined;
  return match[1].startsWith('`') && (match[2] ?? '').includes('`') ? undefined : match[1];
}

// Removes `depth` quote markers from a line inside a quoted fence; undefined when the quote has ended.
function unquote(line: string, depth: number): string | undefined {
  let rest = line;
  for (let n = 0; n < depth; n++) {
    const match = /^\s*>[ ]?/.exec(rest);
    if (match === null) return undefined;
    rest = rest.slice(match[0].length);
  }
  return rest;
}

// A leading `---` block is front matter only when its body is a valid YAML mapping. Returns the index of the
// closing delimiter, or -1.
function frontMatterEnd(lines: string[]): number {
  if (lines[0]?.replace(/^﻿/, '').trimEnd() !== '---') return -1;
  const end = lines.findIndex((l, i) => i > 0 && /^(?:---|\.\.\.)[ \t]*$/.test(l));
  return end > 0 && isFrontMatter(lines.slice(1, end)) ? end : -1;
}

function closesFence(line: string, open: string): boolean {
  return /^(?:`+|~+)$/.test(line) && line.length >= open.length && line.startsWith(open[0] ?? '');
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
  let para: Prefix | undefined;
  let listOpen = false;
  let listOffset = 0;
  const flush = (): void => {
    if (lines.length > 0) blocks.push({ kind: 'paragraph', text: lines.join(' ') });
    lines = [];
  };
  const raw = source.replace(/\r\n?/g, '\n').split('\n');
  const all = raw.map((l) => l.trim());
  for (let i = frontMatterEnd(raw) + 1; i < all.length; i++) {
    const line = all[i] ?? '';
    const prefix = split(raw[i] ?? '');
    if (line === '' || (prefix.quotes > 0 && prefix.text === '')) {
      flush();
      continue;
    }
    if (prefix.markers > 0) {
      listOpen = true;
      listOffset = prefix.offset;
    } else if (prefix.quotes === 0 && prefix.indent === 0) {
      listOpen = false;
      listOffset = 0;
    }
    // Four columns beyond the active list item's content margin make indented code, which neither opens a fence
    // nor forms a rule.
    const code = prefix.indent - (listOpen && prefix.markers === 0 ? listOffset : 0) >= 4;
    const fence = code ? undefined : fenceOf(prefix.text);
    if (fence !== undefined) {
      flush();
      const body: string[] = [];
      for (i++; i < all.length; i++) {
        const inner = unquote(raw[i] ?? '', prefix.quotes);
        if (inner === undefined) {
          i--;
          break;
        }
        // A line dedented below the list item's content margin ends the item, and so the fence.
        if (prefix.markers > 0 && inner.trim() !== '' && inner.length - inner.trimStart().length < prefix.offset) {
          i--;
          break;
        }
        if (closesFence(inner.trim(), fence)) break;
        body.push(prefix.quotes > 0 ? inner : (raw[i] ?? ''));
      }
      blocks.push({ kind: 'code', lines: body });
      continue;
    }
    // A `---` right under text is a setext H2.
    if (!code && lines.length > 0 && para !== undefined && /^-+$/.test(prefix.text) && underlines(para, prefix)) {
      blocks.push({ kind: 'heading', level: 2, text: lines.map((l) => split(l).text).join(' ') });
      lines = [];
      continue;
    }
    if (!code && RULE.test(prefix.text)) {
      flush();
      blocks.push({ kind: 'rule' });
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
    if (lines.length === 0) para = prefix;
    lines.push(line);
  }
  flush();
  return blocks;
}

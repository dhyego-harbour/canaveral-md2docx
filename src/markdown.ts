import { frontMatterEnd } from './frontmatter.ts';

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
const QUOTE = /^ {0,3}>[ \t]?/;
const LIST_ITEM = /^(?:[-*+]|\d{1,9}[.)])( *|\t)/;

// A blockquote marker, or a list item whose content starts at column `indent`.
type Container = { kind: 'quote' } | { kind: 'list'; indent: number };
// A line split into the containers it opens and what is left; `indent` is the leading columns of `content`.
type Line = { containers: Container[]; content: string; indent: number };

function leading(s: string): { cols: number; length: number } {
  const length = s.length - s.trimStart().length;
  let cols = 0;
  for (const c of s.slice(0, length)) cols += c === '\t' ? 4 : 1;
  return { cols, length };
}

// Splits the first list marker off `s`; `width` is the marker plus the spaces up to the item's content.
function listItem(s: string): { width: number; rest: string } | undefined {
  const m = LIST_ITEM.exec(s);
  if (m === null) return undefined;
  const gap = m[1] ?? '';
  const rest = s.slice(m[0].length);
  if (gap === '' && rest !== '') return undefined;
  const marker = m[0].length - gap.length;
  if (rest.trim() === '') return { width: marker + 1, rest: '' };
  if (gap.length > 4) return { width: marker + 1, rest: gap.slice(1) + rest };
  return { width: marker + Math.max(gap.length, 1), rest };
}

function parseLine(line: string): Line {
  const containers: Container[] = [];
  let rest = line;
  for (;;) {
    const lead = leading(rest);
    const s = rest.slice(lead.length);
    if (lead.cols > 3 || THEMATIC_BREAK.test(s.trimEnd())) return { containers, content: rest, indent: lead.cols };
    if (s.startsWith('>')) {
      containers.push({ kind: 'quote' });
      rest = s.slice(s[1] === ' ' || s[1] === '\t' ? 2 : 1);
      continue;
    }
    const item = listItem(s);
    if (item === undefined) return { containers, content: s, indent: lead.cols };
    containers.push({ kind: 'list', indent: lead.cols + item.width });
    rest = item.rest;
  }
}

// Removes the given containers from a line that continues them; undefined when the line does not.
function strip(line: string, containers: Container[]): string | undefined {
  let rest = line;
  for (const c of containers) {
    if (c.kind === 'quote') {
      const m = QUOTE.exec(rest);
      if (m === null) return undefined;
      rest = rest.slice(m[0].length);
    } else if (rest.trim() === '') {
      rest = '';
    } else {
      const lead = leading(rest);
      if (lead.cols < c.indent) return undefined;
      rest = ' '.repeat(lead.cols - c.indent) + rest.slice(lead.length);
    }
  }
  return rest;
}

// Parses a line that may continue the containers of the previous line, so a list item keeps its context
// across continuation lines and blank lines.
function parseIn(line: string, context: Container[]): Line {
  for (let k = context.length; k > 0; k--) {
    const kept = context.slice(0, k);
    const rest = strip(line, kept);
    if (rest === undefined) continue;
    const inner = parseLine(rest);
    return { ...inner, containers: [...kept, ...inner.containers] };
  }
  return parseLine(line);
}

const isRule = (line: Line): boolean => line.indent <= 3 && THEMATIC_BREAK.test(line.content.trim());

function isUnderline(content: string): boolean {
  return leading(content).cols <= 3 && SETEXT_UNDERLINE.test(content.trim());
}

type Fence = { char: string; length: number; indent: number };

// A backtick fence cannot have a backtick in its info string.
function openingFence(line: Line): Fence | undefined {
  if (line.indent > 3) return undefined;
  const content = line.content.trim();
  const marker = FENCE.exec(content)?.[1];
  if (marker === undefined) return undefined;
  if (marker.startsWith('`') && content.slice(marker.length).includes('`')) return undefined;
  return { char: marker.charAt(0), length: marker.length, indent: line.indent };
}

function closesFence(body: string, fence: Fence): boolean {
  const rest = body.trim();
  return leading(body).cols <= 3 && rest.length >= fence.length && [...rest].every((c) => c === fence.char);
}

// True when a line placed between `before` and `after` sits inside a code span that opens above and closes below.
// A backslash escapes a backtick only outside a code span, where it is literal.
function insideCodeSpan(before: string[], after: string[]): boolean {
  const head = before.join('\n');
  const text = `${head}\n-\n${after.join('\n')}`;
  const at = head.length + 1;
  let open: { pos: number; length: number } | undefined;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\' && text[i + 1] === '`' && open === undefined) {
      i++;
    } else if (text[i] === '`') {
      const pos = i;
      while (text[i + 1] === '`') i++;
      const length = i - pos + 1;
      if (open === undefined) {
        open = { pos, length };
      } else if (open.length === length) {
        if (at > open.pos && at < pos) return true;
        open = undefined;
      }
    }
  }
  return false;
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

// The lines of the paragraph that a line at index `from` would join, up to the next blank line.
function paragraphTail(raw: string[], from: number): string[] {
  const tail: string[] = [];
  for (let j = from; j < raw.length && (raw[j] ?? '').trim() !== ''; j++) tail.push((raw[j] ?? '').trim());
  return tail;
}

// True when the text lines starting at `from` are a paragraph in `containers` that a `---` underlines.
function underlinedAhead(raw: string[], from: number, containers: Container[]): boolean {
  for (let j = from; j < raw.length; j++) {
    const content = strip(raw[j] ?? '', containers);
    if (content === undefined || content.trim() === '') return false;
    if (isUnderline(content)) return true;
  }
  return false;
}

export function parseMarkdown(source: string): Block[] {
  const blocks: Block[] = [];
  let lines: string[] = [];
  // The same lines without their container markers, and the containers the paragraph started in.
  let plain: string[] = [];
  let paragraph: Container[] = [];
  // The containers of the last non-blank line, which a later line may continue.
  let context: Container[] = [];
  const flush = (): void => {
    if (lines.length > 0) blocks.push({ kind: 'paragraph', text: lines.join(' ') });
    lines = [];
    plain = [];
  };
  const raw = source.replace(/\r\n?/g, '\n').split('\n');
  for (let i = frontMatterEnd(raw) + 1; i < raw.length; i++) {
    const full = raw[i] ?? '';
    const line = full.trim();
    if (line === '') {
      flush();
      continue;
    }
    const current = parseIn(full, context);
    context = current.containers;
    // A new list item ends the paragraph of the item before it.
    const sibling = current.containers[paragraph.length - 1]?.kind === 'list' && paragraph.at(-1)?.kind === 'list';
    if (lines.length > 0 && sibling && strip(full, paragraph) === undefined) flush();
    const inner = lines.length > 0 ? strip(full, paragraph) : undefined;
    const underline = inner !== undefined && isUnderline(inner);
    if (lines.length > 0 && (underline || isRule(current))) {
      const tail = paragraphTail(raw, i + 1);
      if (plain.some((l) => l.includes('`')) && insideCodeSpan(plain, tail)) {
        lines.push(line);
        plain.push((inner ?? current.content).trim());
        continue;
      }
    }
    if (underline) {
      blocks.push({ kind: 'heading', level: 2, text: plain.join(' ') });
      lines = [];
      plain = [];
      continue;
    }
    if (current.content.trim() === '') {
      // A bare list marker cannot interrupt a paragraph, so it stays text; a blank quote line ends it.
      const marker = current.containers.at(-1)?.kind === 'list' && current.containers.length > paragraph.length;
      if (lines.length > 0 && marker) {
        lines.push(line);
        plain.push(line);
        continue;
      }
      flush();
      continue;
    }
    if (isRule(current)) {
      flush();
      blocks.push({ kind: 'thematicBreak' });
      continue;
    }
    const fence = openingFence(current);
    if (fence !== undefined) {
      flush();
      const code: string[] = [];
      for (i++; i < raw.length; i++) {
        const body = strip(raw[i] ?? '', current.containers);
        // A fence ends with the container it is in; the line that left it is read again.
        if (body === undefined) {
          i--;
          while (code.at(-1) === '') code.pop();
          break;
        }
        if (closesFence(body, fence)) break;
        code.push(body.replace(new RegExp(`^ {0,${fence.indent}}`), ''));
      }
      blocks.push({ kind: 'code', lines: code });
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
      if (isDelimiterRow((raw[i + 1] ?? '').trim(), header.length)) {
        flush();
        const rows: string[][] = [];
        i += 2;
        for (; i < raw.length; i++) {
          const row = (raw[i] ?? '').trim();
          if (!row.includes('|') || HEADING.test(row)) break;
          rows.push(fit(splitRow(row), header.length));
        }
        i--;
        blocks.push({ kind: 'table', header, rows });
        continue;
      }
    }
    // A quoted line that a `---` underlines starts its own paragraph instead of joining the text above.
    const deeper = current.containers.length > paragraph.length;
    if (lines.length > 0 && deeper && underlinedAhead(raw, i, current.containers)) flush();
    if (lines.length === 0) paragraph = current.containers;
    lines.push(line);
    plain.push(current.content.trim());
  }
  flush();
  return blocks;
}

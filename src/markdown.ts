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
// CommonMark thematic break: three or more of one of - * _ (spaces between allowed), indented under 4 columns.
const THEMATIC_BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const SETEXT_H2 = /^ {0,3}-+[ \t]*$/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const BULLET = /^ {0,3}[-*+](?:[ \t]+\S|[ \t]*$)/;
const ORDERED = /^ {0,3}(\d{1,9})[.)](?:[ \t]+\S|[ \t]*$)/;
const BLOCKQUOTE = /^ {0,3}>/;
const YAML_KEY = /^(?:[^\s#'"-][^:]*|"(?:[^"\\]|\\.)*"|'(?:[^']|'')*')[ \t]*:(?:[ \t]|$)/;

// Leading tabs count as 4 columns so the "under 4 columns of indentation" rules see the real indent.
function expandTabs(line: string): string {
  return line.replace(/^[ \t]+/, (ws) => ws.replace(/\t/g, '    '));
}

// Drops blockquote markers and list markers so a rule nested in them (`> ---`, `- ***`) is recognized.
function stripContainers(line: string): string {
  let rest = line;
  for (;;) {
    const next = rest.replace(/^ {0,3}(?:>[ \t]?|(?:[-*+]|\d{1,9}[.)])[ \t]+)/, '');
    if (next === rest) return rest;
    rest = next;
  }
}

// Front matter only if everything between the delimiters is a YAML mapping: top-level `key: value` lines, with
// indented continuations, `- ` sequence items, comments and blank lines allowed. Returns the closing line index.
function frontMatterEnd(raw: string[]): number {
  if (!/^---[ \t]*$/.test(raw[0] ?? '')) return -1;
  let keys = 0;
  for (let i = 1; i < raw.length; i++) {
    const line = raw[i] ?? '';
    if (/^(?:---|\.\.\.)[ \t]*$/.test(line)) return keys > 0 ? i : -1;
    if (line.trim() === '' || line.trim().startsWith('#')) continue;
    if (/^[ \t]/.test(line) || /^-[ \t]/.test(line)) {
      if (keys === 0) return -1;
      continue;
    }
    if (!YAML_KEY.test(line)) return -1;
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
  const original = source.replace(/\r\n?/g, '\n').split('\n');
  const raw = original.map(expandTabs);
  const all = raw.map((l) => l.trim());
  // Set once a list item or blockquote line joins the open paragraph: its `---` is then a rule, not a setext marker.
  let blocked = false;
  for (let i = frontMatterEnd(raw) + 1; i < all.length; i++) {
    const line = all[i] ?? '';
    const indented = raw[i] ?? '';
    if (line === '') {
      flush();
      blocked = false;
      continue;
    }
    const fence = FENCE.exec(indented);
    if (fence?.[1] !== undefined) {
      flush();
      blocked = false;
      const marker = fence[1];
      const code: string[] = [];
      for (i++; i < raw.length; i++) {
        const body = raw[i] ?? '';
        const close = FENCE.exec(body);
        if (close?.[1]?.[0] === marker[0] && close[1].length >= marker.length && body.trim() === close[1]) break;
        code.push(original[i] ?? body);
      }
      blocks.push({ kind: 'code', lines: code });
      continue;
    }
    if (lines.length > 0 && !blocked && SETEXT_H2.test(indented)) {
      blocks.push({ kind: 'heading', level: 2, text: lines.join(' ') });
      lines = [];
      continue;
    }
    if (THEMATIC_BREAK.test(indented) || THEMATIC_BREAK.test(stripContainers(indented))) {
      flush();
      blocked = false;
      blocks.push({ kind: 'thematicBreak' });
      continue;
    }
    // A bullet or `1.` interrupts a paragraph; any other number only starts a list when no paragraph is open.
    const ordered = ORDERED.exec(indented);
    const listLike = BULLET.test(indented) || (ordered !== null && (lines.length === 0 || ordered[1] === '1'));
    if (listLike || BLOCKQUOTE.test(indented)) blocked = true;
    const heading = HEADING.exec(line);
    if (heading?.[1] !== undefined && heading[2] !== undefined) {
      flush();
      blocked = false;
      blocks.push({ kind: 'heading', level: heading[1].length as HeadingLevel, text: heading[2] });
      continue;
    }
    if (UNESCAPED_PIPE.test(line)) {
      const header = splitRow(line);
      if (isDelimiterRow(all[i + 1] ?? '', header.length)) {
        flush();
        blocked = false;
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

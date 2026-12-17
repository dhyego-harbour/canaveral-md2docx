// Decides whether the text between a leading pair of `---` lines is a YAML mapping. No YAML parser is
// installed, so this checks the block-mapping subset front matter uses and rejects anything it cannot
// vouch for: a false "no" only turns the delimiters into rules, a false "yes" would discard content.
const PLAIN_KEY = /^[^\s\-?:,[\]{}#&*!|>'"%@`][^#]*?(?=\s*:(?:\s|$))/;
const BLOCK_SCALAR = /^[|>][+-]?\d?$/;
const ANCHOR = /(?:^|[\s[{,])&([^\s,[\]{}]+)/g;
const ALIAS = /(?:^|[\s[{,])\*([^\s,[\]{}]+)/g;

// Returns the index just past the closing quote that matches the opening one at `start`, or -1.
function quotedEnd(text: string, start: number): number {
  const quote = text[start];
  for (let i = start + 1; i < text.length; i++) {
    if (quote === '"' && text[i] === '\\') {
      i++;
    } else if (text[i] === quote) {
      if (quote === "'" && text[i + 1] === "'") i++;
      else return i + 1;
    }
  }
  return -1;
}

// Blanks quoted strings and a trailing comment so only structure is left. `open` is the quote still
// unclosed at the end of the line, for a string that continues on the next line.
function structure(text: string, open: string | null): { text: string; open: string | null } {
  let out = '';
  let i = 0;
  if (open !== null) {
    const end = quotedEnd(open + text, 0);
    if (end === -1) return { text: '', open };
    i = end - 1;
  }
  while (i < text.length) {
    const ch = text[i] ?? '';
    if ((ch === '"' || ch === "'") && /^$|[\s[{,:]$/.test(out)) {
      const end = quotedEnd(text, i);
      if (end === -1) return { text: out, open: ch };
      out += '""';
      i = end;
    } else if (ch === '#' && (out === '' || /\s$/.test(out))) {
      break;
    } else {
      out += ch;
      i++;
    }
  }
  return { text: out, open: null };
}

function balanced(text: string): boolean {
  const stack: string[] = [];
  for (const ch of text) {
    if (ch === '[' || ch === '{') stack.push(ch === '[' ? ']' : '}');
    else if ((ch === ']' || ch === '}') && stack.pop() !== ch) return false;
  }
  return stack.length === 0;
}

// Every alias must name an anchor defined earlier; a YAML parser reports anything else as unresolved.
function resolves(text: string, anchors: Set<string>): boolean {
  for (const m of text.matchAll(ANCHOR)) if (m[1] !== undefined) anchors.add(m[1]);
  for (const m of text.matchAll(ALIAS)) if (m[1] === undefined || !anchors.has(m[1])) return false;
  return true;
}

function validValue(structural: string, anchors: Set<string>): boolean {
  if (!resolves(structural, anchors)) return false;
  const value = structural.replace(/^\s*(?:[&!]\S*\s*)+/, '').trim();
  if (value === '' || BLOCK_SCALAR.test(value) || /^\*\S+$/.test(value)) return true;
  if (value.startsWith('[') || value.startsWith('{')) return balanced(value);
  if (/^[@`%\]},]/.test(value)) return false;
  return !/:(?:\s|$)/.test(value);
}

// A top-level entry: returns the key and the text after its colon, or null when it is not a mapping key.
function splitEntry(content: string): { key: string; rest: string } | null {
  if (content[0] === '"' || content[0] === "'") {
    const end = quotedEnd(content, 0);
    const after = end === -1 ? '' : content.slice(end);
    if (!/^\s*:(?:\s|$)/.test(after)) return null;
    return { key: content.slice(0, end), rest: after.replace(/^\s*:/, '') };
  }
  const m = PLAIN_KEY.exec(content);
  if (m === null) return null;
  return { key: m[0].trim(), rest: content.slice(m[0].length).replace(/^\s*:/, '') };
}

export function isYamlMapping(text: string): boolean {
  const topKeys = new Set<string>();
  const anchors = new Set<string>();
  let open: string | null = null;
  let inBlockScalar = false;
  let topEmpty = false;
  let entries = 0;
  for (const line of text.split('\n')) {
    if (open !== null) {
      open = structure(line, open).open;
      continue;
    }
    if (line.trim() === '') continue;
    const content = line.trimStart();
    const indent = line.length - content.length;
    if (inBlockScalar) {
      if (indent > 0) continue;
      inBlockScalar = false;
    }
    if (line.slice(0, indent).includes('\t')) return false;
    const body = structure(content, null);
    if (body.text.trim() === '') {
      // A comment line is fine anywhere; an unterminated quote at the start of a line is not.
      if (body.open !== null) return false;
      continue;
    }
    if (indent > 0) {
      // Indented lines belong to the preceding entry; only their anchors and aliases are checked.
      if (!resolves(body.text, anchors)) return false;
      open = body.open;
      continue;
    }
    if (content.startsWith('- ') && topEmpty) {
      if (!resolves(body.text, anchors)) return false;
      open = body.open;
      continue;
    }
    const entry = splitEntry(content);
    if (entry === null || topKeys.has(entry.key)) return false;
    topKeys.add(entry.key);
    const value = structure(entry.rest, null);
    if (!validValue(value.text, anchors)) return false;
    topEmpty = value.text.trim() === '';
    inBlockScalar = BLOCK_SCALAR.test(value.text.trim());
    open = value.open;
    entries++;
  }
  return open === null && entries > 0;
}

import { isMap, parseDocument } from 'yaml';

// A leading `---` block is front matter only when everything between the delimiters is a valid YAML mapping,
// as judged by a standard YAML parser. Anything else keeps its ordinary Markdown meaning.
function isYamlMapping(lines: string[]): boolean {
  const doc = parseDocument(lines.join('\n'), { uniqueKeys: true });
  return doc.errors.length === 0 && isMap(doc.contents);
}

// The index of the line that closes front matter, or -1 when the document has none.
export function frontMatterEnd(raw: string[]): number {
  if (raw[0]?.trimEnd() !== '---') return -1;
  for (let i = 1; i < raw.length; i++) {
    const line = (raw[i] ?? '').trimEnd();
    if (line === '---' || line === '...') return isYamlMapping(raw.slice(1, i)) ? i : -1;
  }
  return -1;
}

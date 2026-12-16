import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import JSZip from 'jszip';
import { convert } from '../src/convert.ts';

async function documentXml(markdown: string): Promise<string> {
  const zip = await JSZip.loadAsync(await convert(markdown));
  const xml = await zip.file('word/document.xml')?.async('string');
  assert.ok(xml);
  return xml;
}

test('[B:convert] converts a heading and a paragraph', async () => {
  const xml = await documentXml('# Quarterly Report\n\nRevenue grew this quarter.\n');
  assert.match(xml, /<w:pStyle w:val="Heading1"\/>/);
  assert.match(xml, /Quarterly Report/);
  assert.match(xml, /Revenue grew this quarter\./);
  // A trailing # is part of the text; only a closing sequence after a space is stripped.
  assert.match(await documentXml('# C#\n'), />C#</);
  assert.match(await documentXml('## Closed ##\n'), />Closed</);
});

test('[B:tables] renders samples/table.md as a bordered Word table with a bold header row', async () => {
  const xml = await documentXml(await readFile(join(import.meta.dirname, '../samples/table.md'), 'utf8'));
  const tables = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/g) ?? [];
  assert.equal(tables.length, 1);
  const rows = tables[0]?.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? [];
  const cells = rows.map((row) => row.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? []);
  assert.deepEqual(
    cells.map((r) => r.length),
    [3, 3, 3],
  );
  assert.match(cells[2]?.[2] ?? '', />a\|b</);
  for (const cell of cells.flat()) {
    const borders = /<w:tcBorders>([\s\S]*?)<\/w:tcBorders>/.exec(cell)?.[1] ?? '';
    for (const side of ['top', 'bottom', 'left', 'right']) {
      assert.match(borders, new RegExp(`<w:${side} w:val="single"`));
    }
  }
  const [header, ...body] = rows;
  assert.match(header ?? '', /<w:tblHeader\/>/);
  assert.equal(header?.match(/<w:b\/>/g)?.length, 3);
  for (const row of body) assert.doesNotMatch(row, /<w:tblHeader\/>|<w:b\/>/);
  assert.match(tables[0] ?? '', /<w:tblW w:type="pct" w:w="100%"\/>/);
});

import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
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

test('[B:tables] converts a sample file into a bordered Word table', async () => {
  const xml = await documentXml(await readFile(new URL('./fixtures/table.md', import.meta.url), 'utf8'));
  assert.equal(xml.match(/<w:tbl>/g)?.length, 1);
  const rows = xml.match(/<w:tr[ >][\s\S]*?<\/w:tr>/g) ?? [];
  assert.equal(rows.length, 4);
  const texts = rows.map((row) =>
    (row.match(/<w:tc>[\s\S]*?<\/w:tc>/g) ?? []).map((cell) =>
      [...cell.matchAll(/<w:t[ >][^<]*|<w:t>[^<]*/g)].map((m) => m[0].replace(/^<w:t[^>]*>/, '')).join(''),
    ),
  );
  assert.deepEqual(texts, [
    ['Region', 'Units', 'Revenue'],
    ['North', '10', '100'],
    ['South', '20', '200'],
    ['East', '30', '300'],
  ]);
  assert.match(rows[0] ?? '', /<w:tblHeader\/>/);
  assert.equal(rows[0]?.match(/<w:b\/>/g)?.length, 3);
  for (const row of rows.slice(1)) assert.doesNotMatch(row, /<w:tblHeader\/>|<w:b\/>/);
  for (const side of ['top', 'bottom', 'left', 'right', 'insideH', 'insideV']) {
    assert.match(xml, new RegExp(`<w:${side} w:val="single"`));
  }
  assert.equal(xml.match(/<w:tcBorders>/g)?.length, 12);
});

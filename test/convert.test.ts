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

test('[B:tables] converts the sample table to a full-width bordered Word table', async () => {
  const markdown = await readFile(join(import.meta.dirname, '../samples/table.md'), 'utf8');
  const xml = await documentXml(markdown);
  assert.equal(xml.match(/<w:tbl>/g)?.length, 1);
  assert.equal(xml.match(/<w:tr[ >]/g)?.length, 3);
  assert.equal(xml.match(/<w:tc>/g)?.length, 9);
  assert.equal(xml.match(/<w:tblHeader\/>/g)?.length, 1);
  assert.equal(xml.match(/<w:b\/>/g)?.length, 3);
  assert.match(xml, /<w:tblW [^>]*w:type="pct"/);
  assert.match(xml, /<w:tblW [^>]*w:w="100%"/);
  assert.match(xml, />New York</);
  assert.match(xml, />After the table\.</);
});

test('[B:horizontal-rules] renders --- as a bordered empty paragraph between two paragraphs', async () => {
  const xml = await documentXml('One\n\n---\n\nTwo\n');
  const paragraphs = xml.match(/<w:p>.*?<\/w:p>/gs) ?? [];
  assert.equal(paragraphs.length, 3);
  const [one, rule, two] = paragraphs;
  assert.match(one ?? '', /One<\/w:t>/);
  assert.doesNotMatch(one ?? '', /<w:pBdr>/);
  assert.match(rule ?? '', /<w:pBdr><w:bottom [^>]*w:val="single"[^>]*\/><\/w:pBdr>/);
  assert.doesNotMatch(rule ?? '', /<w:r>|<w:t[ >]/);
  assert.match(two ?? '', /Two<\/w:t>/);
  assert.doesNotMatch(two ?? '', /<w:pBdr>/);
});

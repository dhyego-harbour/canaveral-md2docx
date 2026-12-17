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

test('[B:rules] converts a rule to a bordered empty paragraph and leaves fenced --- as text', async () => {
  const xml = await documentXml('Before\n\n---\n\nAfter\n\n```\n---\n```\n');
  assert.equal(xml.match(/<w:pBdr>/g)?.length, 1);
  const paragraphs = xml.match(/<w:p[ >].*?<\/w:p>/gs) ?? [];
  assert.equal(paragraphs.length, 4);
  assert.match(paragraphs[0] ?? '', />Before</);
  assert.doesNotMatch(paragraphs[0] ?? '', /<w:pBdr>/);
  assert.match(paragraphs[1] ?? '', /<w:pBdr><w:bottom [^>]*w:val="single"[^>]*\/><\/w:pBdr>/);
  assert.doesNotMatch(paragraphs[1] ?? '', /<w:t[ >]/);
  assert.match(paragraphs[2] ?? '', />After</);
  assert.doesNotMatch(paragraphs[2] ?? '', /<w:pBdr>/);
  assert.match(xml, />---</);
});

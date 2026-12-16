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

test('[B:rules] converts --- into a bordered empty paragraph between two paragraphs', async () => {
  const xml = await documentXml('Above\n\n---\n\nBelow\n');
  const paragraphs = xml.match(/<w:p>.*?<\/w:p>/gs) ?? [];
  const above = paragraphs.findIndex((p) => p.includes('>Above<'));
  assert.ok(above >= 0);
  assert.equal(above, paragraphs.findIndex((p) => p.includes('>Below<')) - 2);
  const rule = paragraphs[above + 1] ?? '';
  assert.match(rule, /^<w:p><w:pPr><w:pBdr><w:bottom [^>]*w:val="single"[^>]*\/><\/w:pBdr>.*<\/w:pPr><\/w:p>$/s);
  assert.doesNotMatch(rule, /<w:r>|<w:t[ >]/);
  assert.doesNotMatch(rule, /<w:(?:top|left|right)[ >]/);
  assert.equal(xml.match(/<w:pBdr>/g)?.length, 1);
});

test('[B:rules] keeps adjacent rules as separate lines', async () => {
  const xml = await documentXml('---\n\n***\n');
  const spaces = [...xml.matchAll(/<w:bottom [^>]*w:space="(\d+)"/g)].map((m) => m[1]);
  assert.equal(spaces.length, 2);
  assert.notEqual(spaces[0], spaces[1]);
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

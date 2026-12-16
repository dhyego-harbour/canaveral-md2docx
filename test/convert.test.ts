import assert from 'node:assert/strict';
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

test('[B:tables] converts a pipe table', async () => {
  const xml = await documentXml('| Name | Qty | Note |\n| --- | --- | --- |\n| Apple | 3 | a\\|b |\n| Pear | 5 | |\n\nAfter.\n');
  assert.equal(xml.match(/<w:tbl>/g)?.length, 1);
  assert.equal(xml.match(/<w:tr>/g)?.length, 3);
  assert.equal(xml.match(/<w:tc>/g)?.length, 9);
  assert.match(xml, /<w:tblHeader\/>/);
  assert.match(xml, /<w:b\/>/);
  assert.match(xml, /<w:top w:val="single"/);
  assert.match(xml, />a\|b</);
  assert.match(xml, />After\./);
  // A pipe line without a delimiter row stays a paragraph.
  assert.doesNotMatch(await documentXml('a | b\nc | d\n'), /<w:tbl>/);
});

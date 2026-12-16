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
  const xml = await documentXml(
    '| Region | Units | Revenue |\n| --- | --- | --- |\n| North | 120 | 4,800 |\n| South | 95 | 3,990 |\n\nAfter.\n',
  );
  assert.equal(xml.match(/<w:tbl>/g)?.length, 1);
  assert.equal(xml.match(/<w:tr>/g)?.length, 3);
  assert.equal(xml.match(/<w:tc>/g)?.length, 9);
  assert.equal(xml.match(/<w:tblHeader\/>/g)?.length, 1);
  assert.match(xml, /<w:b\/>[^]*?Region/);
  assert.match(xml, /<w:tblBorders>/);
  assert.match(xml, /4,800/);
  // Without a delimiter row the pipes stay a paragraph.
  assert.doesNotMatch(await documentXml('| a | b |\n| c | d |\n'), /<w:tbl>/);
});

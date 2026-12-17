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

const RULE = /<w:p><w:pPr><w:pBdr><w:bottom [^>]*w:val="single"[^>]*\/><\/w:pBdr><w:spacing [^>]*\/><\/w:pPr><\/w:p>/g;

test('[B:rules] renders ---, *** and ___ as bordered empty paragraphs between paragraphs', async () => {
  const xml = await documentXml('One\n\n---\n\nTwo\n\n***\n\n___\n\nThree\n');
  assert.equal(xml.match(RULE)?.length, 3);
  assert.match(xml, />One<\/w:t><\/w:r><\/w:p><w:p><w:pPr><w:pBdr>/);
});

test('[B:rules] renders a rule inside a list item and a blockquote the same way', async () => {
  const xml = await documentXml('- item\n\n  ---\n\n> quote\n>\n> ---\n');
  assert.equal(xml.match(RULE)?.length, 2);
  assert.match(xml, />- item</);
  assert.match(xml, />&gt; quote</);
});

test('[B:rules] keeps --- literal in a code fence and in inline code', async () => {
  const xml = await documentXml('```\n---\n```\n\nUse `---` here\n');
  assert.equal(xml.match(RULE), null);
  assert.match(xml, />---</);
  assert.match(xml, /Use `---` here/);
});

test('[B:rules] treats --- under a text line as a setext H2, not a rule', async () => {
  const xml = await documentXml('Title\n---\n');
  assert.equal(xml.match(RULE), null);
  assert.match(xml, /<w:pStyle w:val="Heading2"\/>/);
});

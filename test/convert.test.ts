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

// A boolean Word property is on when present without a w:val or with a true value.
function isOn(xml: string, name: string): boolean {
  return [...xml.matchAll(new RegExp(`<w:${name}(?: w:val="([^"]*)")?/>`, 'g'))].some(
    (m) => m[1] === undefined || ['1', 'true', 'on'].includes(m[1]),
  );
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

test('[B:tables] converts the sample pipe table into a bordered table with a bold header row', async () => {
  const xml = await documentXml(await readFile(new URL('../samples/table.md', import.meta.url), 'utf8'));
  assert.equal(xml.match(/<w:tbl>/g)?.length, 1);
  assert.equal(xml.match(/<w:tr>/g)?.length, 3);
  assert.equal(xml.match(/<w:tc>/g)?.length, 9);
  assert.equal(xml.match(/<w:tcBorders>/g)?.length, 9);
  const [header, ...body] = xml.match(/<w:tr>[^]*?<\/w:tr>/g) ?? [];
  assert.ok(header);
  assert.ok(isOn(header, 'tblHeader'));
  assert.equal(header.match(/<w:b(?: [^>]*)?\/>/g)?.filter((tag) => isOn(tag, 'b')).length, 3);
  assert.ok(!isOn(body.join(''), 'tblHeader') && !isOn(body.join(''), 'b'));
  assert.match(body.join(''), /4,800/);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import JSZip from 'jszip';
import { convert } from '../src/convert.ts';

test('[B:convert] converts a heading and a paragraph', async () => {
  const zip = await JSZip.loadAsync(await convert('# Quarterly Report\n\nRevenue grew this quarter.\n'));
  const xml = await zip.file('word/document.xml')?.async('string');
  assert.ok(xml);
  assert.match(xml, /<w:pStyle w:val="Heading1"\/>/);
  assert.match(xml, /Quarterly Report/);
  assert.match(xml, /Revenue grew this quarter\./);
});

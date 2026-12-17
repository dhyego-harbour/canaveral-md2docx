import assert from 'node:assert/strict';
import { test } from 'node:test';
import JSZip from 'jszip';
import { convert } from '../src/convert.ts';
import { parseMarkdown } from '../src/markdown.ts';

const RULE = { kind: 'thematicBreak' };
const para = (text: string) => ({ kind: 'paragraph', text });
const h2 = (text: string) => ({ kind: 'heading', level: 2, text });

test('[B:hr] parses a standalone rule and a rule between paragraphs', () => {
  assert.deepEqual(parseMarkdown('---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('One\n\n---  \n\nTwo\n'), [para('One'), RULE, para('Two')]);
});

test('[B:hr] accepts *** and ___', () => {
  assert.deepEqual(parseMarkdown('***\n\n___\n'), [RULE, RULE]);
  assert.deepEqual(parseMarkdown('One\n***\nTwo\n'), [para('One'), RULE, para('Two')]);
});

test('[B:hr] keeps --- literal in code fences and inline code', () => {
  assert.deepEqual(parseMarkdown('```\n---\n```\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(parseMarkdown('Use `---` here\n'), [para('Use `---` here')]);
});

test('[B:hr] --- under a text line is a setext H2', () => {
  assert.deepEqual(parseMarkdown('Title\n---\n'), [h2('Title')]);
});

test('[B:hr] list-like lines block setext only when they can interrupt a paragraph', () => {
  assert.deepEqual(parseMarkdown('Intro\n1. item\n---\n'), [para('Intro 1. item'), RULE]);
  assert.deepEqual(parseMarkdown('Intro\n    1. continuation\n---\n'), [h2('Intro 1. continuation')]);
  assert.deepEqual(parseMarkdown('Intro\n2. item\n---\n'), [h2('Intro 2. item')]);
});

test('[B:hr] rules inside list items and blockquotes', () => {
  assert.deepEqual(parseMarkdown('- ---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('> ---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('> quote\n---\n'), [para('> quote'), RULE]);
});

test('[B:hr] front matter delimiters are not rules; invalid front matter falls back', () => {
  assert.deepEqual(parseMarkdown('---\ntitle: Hi\n"a:b": 1\n---\nBody\n'), [para('Body')]);
  assert.deepEqual(parseMarkdown('---\nnot yaml\n---\nBody\n'), [RULE, h2('not yaml'), para('Body')]);
});

test('[B:hr] renders a rule as a bordered empty paragraph between two paragraphs', async () => {
  const zip = await JSZip.loadAsync(await convert('One\n\n---\n\nTwo\n'));
  const xml = await zip.file('word/document.xml')?.async('string');
  assert.ok(xml);
  assert.match(xml, /One<\/w:t>.*<w:pBdr><w:bottom [^>]*w:val="single"[^>]*\/><\/w:pBdr>.*Two<\/w:t>/s);
  assert.equal(xml.match(/<w:pBdr>/g)?.length, 1);
});

test('[B:hr] an indented list-like line does not interrupt a paragraph before a setext marker', () => {
  assert.deepEqual(parseMarkdown('Intro\n    1. continuation\n---\n'), [h2('Intro 1. continuation')]);
  assert.deepEqual(parseMarkdown('Intro\n\t1. continuation\n---\n'), [h2('Intro 1. continuation')]);
});

test('[B:hr] fenced code keeps its original leading tabs', () => {
  assert.deepEqual(parseMarkdown('```\n\t---\n```\n'), [{ kind: 'code', lines: ['\t---'] }]);
});

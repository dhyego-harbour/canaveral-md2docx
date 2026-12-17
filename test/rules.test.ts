import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import JSZip from 'jszip';
import { convert } from '../src/convert.ts';
import { isYamlMapping } from '../src/frontmatter.ts';
import { parseMarkdown } from '../src/markdown.ts';

const P = (text: string) => ({ kind: 'paragraph', text });
const RULE = { kind: 'rule' };

test('[B:horizontal-rule-between-paragraphs] a standalone --- is a rule between two paragraphs', () => {
  assert.deepEqual(parseMarkdown('One.\n\n---\n\nTwo.\n'), [P('One.'), RULE, P('Two.')]);
  assert.deepEqual(parseMarkdown('---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('One.\n\n---  \nTwo.\n'), [P('One.'), RULE, P('Two.')]);
});

test('[B:horizontal-rule-markers] *** and ___ are rules too, even directly under text', () => {
  assert.deepEqual(parseMarkdown('A\n\n***\n\n___\n\nB'), [P('A'), RULE, RULE, P('B')]);
  assert.deepEqual(parseMarkdown('A\n***\nB\n___\n'), [P('A'), RULE, P('B'), RULE]);
});

test('[B:horizontal-rule-literal] --- in a code fence or inline code stays literal', () => {
  assert.deepEqual(parseMarkdown('```\n---\n```\n'), [P('``` --- ```')]);
  assert.deepEqual(parseMarkdown('Use `---` for a rule.\n'), [P('Use `---` for a rule.')]);
  assert.deepEqual(parseMarkdown('~~~\ntext\n---\n~~~\n'), [P('~~~ text --- ~~~')]);
  // A longer fence is not closed by a shorter one, so the --- after it is still code.
  assert.deepEqual(parseMarkdown('````\n```\n---\n````\n'), [P('```` ``` --- ````')]);
  // A closed fence is finished before the next block, even without a blank line.
  assert.deepEqual(parseMarkdown('```\ncode\n```\n---\n'), [P('``` code ```'), RULE]);
  assert.deepEqual(parseMarkdown('> ```\n> ---\n> ```\n'), [P('> ``` > --- > ```')]);
  assert.deepEqual(parseMarkdown('before `code\n---\nmore` after\n'), [P('before `code --- more` after')]);
});

test('[B:horizontal-rule-setext] --- directly under a text line is an H2', () => {
  assert.deepEqual(parseMarkdown('Title\n---\n'), [{ kind: 'heading', level: 2, text: 'Title' }]);
  assert.deepEqual(parseMarkdown('Title\n\n---\n'), [P('Title'), RULE]);
});

test('[B:horizontal-rule-containers] rules inside list items and blockquotes render as rules', () => {
  assert.deepEqual(parseMarkdown('> ---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('>---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('- ***\n'), [RULE]);
  assert.deepEqual(parseMarkdown('1. ___\n'), [RULE]);
  assert.deepEqual(parseMarkdown('> quote\n\n> ---\n'), [P('> quote'), RULE]);
});

test('[B:horizontal-rule-front-matter] a leading valid YAML mapping is front matter, not rules', () => {
  assert.deepEqual(parseMarkdown('---\ntitle: Hi\n"a: b": 1\n---\n\nBody.\n'), [P('Body.')]);
  assert.deepEqual(parseMarkdown('---\ntitle: Hi\ntags:\n  - a\n  - b\n---\nBody.\n'), [P('Body.')]);
  // Not at the very start of the file, so it is rules.
  assert.deepEqual(parseMarkdown('Intro.\n\n---\n\ntitle: Hi\n\n---\n'), [P('Intro.'), RULE, P('title: Hi'), RULE]);
});

test('[B:horizontal-rule-front-matter-invalid] an invalid mapping falls back to rules and keeps the content', () => {
  const h2 = (text: string) => ({ kind: 'heading', level: 2, text });
  assert.deepEqual(parseMarkdown('---\nJust prose here.\n---\n'), [RULE, h2('Just prose here.')]);
  assert.deepEqual(parseMarkdown('---\n\n---\nBody.\n'), [RULE, RULE, P('Body.')]);
  assert.deepEqual(parseMarkdown('---\n- a\n- b\n---\n'), [RULE, h2('- a - b')]);
});

test('[B:horizontal-rule-front-matter-alias] unresolved aliases are not front matter', () => {
  assert.equal(isYamlMapping('base: &b 1\ncopy: *b'), true);
  assert.equal(isYamlMapping('copy: *missing'), false);
  assert.equal(isYamlMapping('copy: [*missing]'), false);
  assert.equal(isYamlMapping('copy: *b\nbase: &b 1'), false);
  assert.equal(isYamlMapping('copy: [*b, &b 1]'), false);
  assert.equal(isYamlMapping('base: &b 1\ncopy: [*b]'), true);
  assert.equal(isYamlMapping('note: see &b and *b'), true);
  assert.equal(isYamlMapping('self: &a [*a]'), false);
  assert.equal(isYamlMapping('parent:\n  child: *missing'), false);
  assert.deepEqual(parseMarkdown('---\ncopy: *missing\n---\nBody.\n'), [
    RULE,
    { kind: 'heading', level: 2, text: 'copy: *missing' },
    P('Body.'),
  ]);
});

test('[B:horizontal-rule-front-matter-syntax] YAML syntax errors are not front matter', () => {
  assert.equal(isYamlMapping('title: "unterminated'), false);
  assert.equal(isYamlMapping('a: b: c'), false);
  assert.equal(isYamlMapping('a: [1, 2'), false);
  assert.equal(isYamlMapping('parent:\n  child: [1, 2'), false);
  assert.equal(isYamlMapping('{title: Hi}'), true);
  assert.equal(isYamlMapping('{title: Hi, tags: [a, b]}'), true);
  assert.equal(isYamlMapping('parent:\n  child: [1, 2]\n  other: {x: 1}'), true);
  assert.equal(isYamlMapping('[a, b]'), false);
  assert.deepEqual(parseMarkdown('---\nparent:\n  child: [1, 2\n---\nBody.\n'), [
    RULE,
    { kind: 'heading', level: 2, text: 'parent: child: [1, 2' },
    P('Body.'),
  ]);
  assert.equal(isYamlMapping('a: 1\na: 2'), false);
  assert.equal(isYamlMapping('key: |\n  block: with: colons\nnext: 1'), true);
  assert.equal(isYamlMapping("'a: b': 'it''s'"), true);
});

test('[B:horizontal-rule-convert] converts the sample to bordered empty paragraphs', async () => {
  const markdown = await readFile(join(import.meta.dirname, '../samples/horizontal-rule.md'), 'utf8');
  const zip = await JSZip.loadAsync(await convert(markdown));
  const xml = await zip.file('word/document.xml')?.async('string');
  assert.ok(xml);
  const bordered = xml.match(/<w:p>(?:(?!<\/w:p>).)*<w:pBdr><w:bottom [^>]*\/><\/w:pBdr>(?:(?!<\/w:p>).)*<\/w:p>/g);
  assert.equal(bordered?.length, 3);
  assert.ok(bordered?.every((p) => !p.includes('<w:t')));
  assert.match(xml, /w:val="Heading2"/);
  assert.match(xml, />Second paragraph, after a `---` rule\.</);
});

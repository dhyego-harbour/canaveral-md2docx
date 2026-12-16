import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMarkdown } from '../src/markdown.ts';

const RULE = { kind: 'rule' };
const para = (text: string) => ({ kind: 'paragraph', text });
const h2 = (text: string) => ({ kind: 'heading', level: 2, text });

test('[B:rules] turns ---, *** and ___ into rules between paragraphs', () => {
  for (const mark of ['---', '***', '___', '- - -', '---  ']) {
    assert.deepEqual(parseMarkdown(`One\n\n${mark}\n\nTwo\n`), [para('One'), RULE, para('Two')]);
  }
  assert.deepEqual(parseMarkdown('---\n'), [RULE]);
});

test('[B:rules] keeps --- under a text line as a setext H2', () => {
  assert.deepEqual(parseMarkdown('Title\n---\n'), [h2('Title')]);
  assert.deepEqual(parseMarkdown('Title\n***\n'), [para('Title'), RULE]);
});

test('[B:rules] leaves --- inside a code fence literal', () => {
  assert.deepEqual(parseMarkdown('```\n---\n***\n```\n\nafter\n'), [
    { kind: 'code', lines: ['---', '***'] },
    para('after'),
  ]);
});

test('[B:rules] leaves --- inside inline code literal', () => {
  assert.deepEqual(parseMarkdown('Use `---` for a rule\n'), [para('Use `---` for a rule')]);
});

test('[B:rules] finds rules in list items and blockquotes', () => {
  assert.deepEqual(parseMarkdown('* ---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('1. ---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('- > ---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('> > ---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('> quoted\n>\n> ---\n'), [para('> quoted'), RULE]);
});

test('[B:rules] keeps an adjacent --- under quoted or listed text a setext H2', () => {
  assert.deepEqual(parseMarkdown('> Title\n> ---\n'), [h2('Title')]);
  assert.deepEqual(parseMarkdown('- Item\n  ---\n'), [h2('Item')]);
  assert.deepEqual(parseMarkdown('- Item\n---\n'), [para('- Item'), RULE]);
});

test('[B:rules] recognizes fences inside blockquotes and list items', () => {
  assert.deepEqual(parseMarkdown('> ```\n> ---\n> ```\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(parseMarkdown('- ```\n  ---\n  ```\n'), [{ kind: 'code', lines: ['  ---'] }]);
});

test('[B:rules] closes a fence only with its own character', () => {
  assert.deepEqual(parseMarkdown('```\n---\n`~~\n---\n```\n'), [{ kind: 'code', lines: ['---', '`~~', '---'] }]);
  assert.deepEqual(parseMarkdown('~~~\n---\n```\n---\n~~~\n'), [{ kind: 'code', lines: ['---', '```', '---'] }]);
});

test('[B:rules] treats an indented --- as text, not a rule or an underline', () => {
  assert.deepEqual(parseMarkdown('    ---\n'), [para('---')]);
  assert.deepEqual(parseMarkdown('Title\n    ---\n'), [para('Title ---')]);
  assert.deepEqual(parseMarkdown('   ---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('- Item\n      ---\n'), [para('- Item ---')]);
  assert.deepEqual(parseMarkdown('- Item\n   ---\n'), [h2('Item')]);
});

test('[B:rules] ends a list fence at the end of its list item', () => {
  assert.deepEqual(parseMarkdown('- ```\n  literal\n\n---\n'), [{ kind: 'code', lines: ['  literal', ''] }, RULE]);
});

test('[B:rules] accepts plain keys that hold a colon without a space', () => {
  assert.deepEqual(parseMarkdown('---\nurl:http: value\n---\n\nBody\n'), [para('Body')]);
});

test('[B:rules] skips valid YAML front matter', () => {
  const valid = [
    'title: x',
    '"a: b": c\ntags: [a, b]',
    '? title\n: x',
    'base: &b 1\ncopy: *b',
    'list:\n  - a\n  - k: v',
    'text: |\n  ---\n  more',
    '{title: x}',
    'title:\n  hello',
    'a: b # note\nc: d',
    'long: one\n  two',
  ];
  for (const body of valid) {
    assert.deepEqual(parseMarkdown(`---\n${body}\n---\n\nBody\n`), [para('Body')], body);
  }
});

test('[B:rules] keeps invalid YAML front matter as Markdown', () => {
  const asText = (body: string) => [RULE, h2(body.split('\n').map((l) => l.trim()).join(' ')), para('Body')];
  const invalid = [
    'title: *missing',
    'just text',
    'a: 1\na: 2',
    'a: b: c',
    'a: "open',
    'title: [a}',
    'a: b\n  c: d',
    'a: b # x\n  c: d',
  ];
  for (const body of invalid) {
    assert.deepEqual(parseMarkdown(`---\n${body}\n---\n\nBody\n`), asText(body), body);
  }
  assert.deepEqual(parseMarkdown('---\n- a\n- b\n---\n\nBody\n'), [RULE, para('- a - b'), RULE, para('Body')]);
  assert.deepEqual(parseMarkdown('---\n\n---\n\nBody\n'), [RULE, RULE, para('Body')]);
});

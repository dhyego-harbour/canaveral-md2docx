import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMarkdown } from '../src/markdown.ts';

const RULE = { kind: 'rule' };
const para = (text: string) => ({ kind: 'paragraph', text });

test('[B:rules] turns ---, *** and ___ into rules between paragraphs', () => {
  for (const mark of ['---', '***', '___', '- - -', '---  ']) {
    assert.deepEqual(parseMarkdown(`One\n\n${mark}\n\nTwo\n`), [para('One'), RULE, para('Two')]);
  }
  assert.deepEqual(parseMarkdown('---\n'), [RULE]);
});

test('[B:rules] keeps --- under a text line as a setext H2', () => {
  assert.deepEqual(parseMarkdown('Title\n---\n'), [{ kind: 'heading', level: 2, text: 'Title' }]);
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
  assert.deepEqual(parseMarkdown('> quoted\n> ---\n'), [para('> quoted'), RULE]);
});

test('[B:rules] skips valid YAML front matter but treats other leading --- as rules', () => {
  const valid = [
    'title: x',
    '"a: b": c\ntags: [a, b]',
    '? title\n: x',
    'base: &b 1\ncopy: *b',
    'list:\n  - a\n  - k: v',
    'text: |\n  ---\n  more',
  ];
  for (const body of valid) {
    assert.deepEqual(parseMarkdown(`---\n${body}\n---\n\nBody\n`), [para('Body')], body);
  }
  const invalid = ['title: *missing', 'just text', '- a\n- b', 'a: 1\na: 2', 'a: b: c', 'a: "open', ''];
  for (const body of invalid) {
    assert.ok(parseMarkdown(`---\n${body}\n---\n\nBody\n`).some((b) => b.kind === 'rule'), body);
  }
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMarkdown, splitRow } from '../src/markdown.ts';

test('[B:tables] parses a basic table', () => {
  assert.deepEqual(parseMarkdown('| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n'), [
    { kind: 'table', header: ['A', 'B'], rows: [['1', '2'], ['3', '4']] },
  ]);
});

test('[B:tables] accepts rows without outer pipes and ignores alignment markers', () => {
  assert.deepEqual(parseMarkdown('A | B\n:--- | ---:\n1 | 2\n'), [
    { kind: 'table', header: ['A', 'B'], rows: [['1', '2']] },
  ]);
});

test('[B:tables] turns an escaped pipe into a literal pipe', () => {
  assert.deepEqual(splitRow('| a \\| b | c |'), ['a | b', 'c']);
});

test('[B:tables] keeps a body row whose only pipe is escaped', () => {
  assert.deepEqual(parseMarkdown('A | B\n--- | ---\na \\| b\n'), [
    { kind: 'table', header: ['A', 'B'], rows: [['a | b', '']] },
  ]);
});

test('[B:tables] pads short rows and drops extra cells', () => {
  assert.deepEqual(parseMarkdown('| A | B |\n| - | - |\n| 1 |\n| 1 | 2 | 3 |\n'), [
    { kind: 'table', header: ['A', 'B'], rows: [['1', ''], ['1', '2']] },
  ]);
});

test('[B:tables] keeps lines as a paragraph without a valid delimiter row', () => {
  assert.deepEqual(parseMarkdown('| A | B |\n| x | y |\n'), [
    { kind: 'paragraph', text: '| A | B | | x | y |' },
  ]);
  assert.deepEqual(parseMarkdown('| A | B |\n| --- |\n'), [
    { kind: 'paragraph', text: '| A | B | | --- |' },
  ]);
  assert.deepEqual(parseMarkdown('Status \\| pending\n---\n'), [
    { kind: 'heading', level: 2, text: 'Status \\| pending' },
  ]);
});

test('[B:tables] ends a table at a blank line, a non-table line or a heading', () => {
  assert.deepEqual(parseMarkdown('| A |\n| - |\n| 1 |\n\nAfter.\n'), [
    { kind: 'table', header: ['A'], rows: [['1']] },
    { kind: 'paragraph', text: 'After.' },
  ]);
  assert.deepEqual(parseMarkdown('| A |\n| - |\n| 1 |\nNo pipes\n'), [
    { kind: 'table', header: ['A'], rows: [['1']] },
    { kind: 'paragraph', text: 'No pipes' },
  ]);
  assert.deepEqual(parseMarkdown('| A | B |\n| - | - |\n| 1 | 2 |\n# Next | Details\n'), [
    { kind: 'table', header: ['A', 'B'], rows: [['1', '2']] },
    { kind: 'heading', level: 1, text: 'Next | Details' },
  ]);
});

const RULE = { kind: 'rule' };

test('[B:rules] turns ---, *** and ___ into rules between paragraphs', () => {
  for (const marker of ['---', '***', '___', '---  ']) {
    assert.deepEqual(parseMarkdown(`One.\n\n${marker}\n\nTwo.\n`), [
      { kind: 'paragraph', text: 'One.' },
      RULE,
      { kind: 'paragraph', text: 'Two.' },
    ]);
  }
  assert.deepEqual(parseMarkdown('---\n'), [RULE]);
});

test('[B:rules] reads --- under a text line as a setext H2 and *** as a rule', () => {
  assert.deepEqual(parseMarkdown('Title\n---\n'), [{ kind: 'heading', level: 2, text: 'Title' }]);
  assert.deepEqual(parseMarkdown('Text\n***\n'), [{ kind: 'paragraph', text: 'Text' }, RULE]);
});

test('[B:rules] keeps --- literal in fenced and inline code', () => {
  assert.deepEqual(parseMarkdown('```\n---\n```\n\nUse `---` here.\n'), [
    { kind: 'code', lines: ['---'] },
    { kind: 'paragraph', text: 'Use `---` here.' },
  ]);
});

test('[B:rules] finds rules inside list items and blockquotes', () => {
  assert.deepEqual(parseMarkdown('- ---\n\n> ---\n\n> > ***\n'), [RULE, RULE, RULE]);
});

test('[B:rules] skips leading front matter only when it is a YAML mapping', () => {
  assert.deepEqual(parseMarkdown('---\ntitle: Report\n"a: b": 1\n---\nBody.\n'), [
    { kind: 'paragraph', text: 'Body.' },
  ]);
  // Not a mapping: the opening --- is a rule and the closing one a setext marker.
  assert.deepEqual(parseMarkdown('---\nJust text\n---\n'), [
    RULE,
    { kind: 'heading', level: 2, text: 'Just text' },
  ]);
  assert.deepEqual(parseMarkdown('---\n- a\n- b\n---\n').at(0), RULE);
  assert.deepEqual(parseMarkdown('---\nkey: [unclosed\n---\nBody\n').at(0), RULE);
  // Only at the very start of the file.
  assert.deepEqual(parseMarkdown('Intro.\n\n---\ntitle: x\n---\n').at(1), RULE);
});

test('[B:rules] finds rules inside ordered list items', () => {
  assert.deepEqual(parseMarkdown('1. ---\n\n2) ***\n'), [RULE, RULE]);
});

test('[B:rules] keeps --- literal in fences inside blockquotes and lists', () => {
  assert.deepEqual(parseMarkdown('> ```\n> ---\n> ```\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(parseMarkdown('- ```\n  ---\n  ```\n'), [{ kind: 'code', lines: ['  ---'] }]);
});

test('[B:rules] closes a fence only on a bare closing fence line', () => {
  assert.deepEqual(parseMarkdown('```\n```text\n---\n```\n'), [
    { kind: 'code', lines: ['```text', '---'] },
  ]);
});

test('[B:rules] treats a line opening with an inline code span as text, not a fence', () => {
  assert.deepEqual(parseMarkdown('```---``` here\n\nNext.\n'), [
    { kind: 'paragraph', text: '```---``` here' },
    { kind: 'paragraph', text: 'Next.' },
  ]);
});

test('[B:rules] keeps list and blockquote lines out of setext headings', () => {
  assert.deepEqual(parseMarkdown('- item\n---\n'), [{ kind: 'paragraph', text: '- item' }, RULE]);
  assert.deepEqual(parseMarkdown('> quote\n---\n'), [{ kind: 'paragraph', text: '> quote' }, RULE]);
});

test('[B:rules] keeps an indented --- inside a YAML block scalar as front matter', () => {
  assert.deepEqual(parseMarkdown('---\ndescription: |\n  ---\n  details\n---\nBody\n'), [
    { kind: 'paragraph', text: 'Body' },
  ]);
});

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

test('[B:rules] parses ---, *** and ___ as rules and spaced variants too', () => {
  assert.deepEqual(parseMarkdown('---\n\n***\n\n___\n\n- - -\n'), [
    { kind: 'rule' },
    { kind: 'rule' },
    { kind: 'rule' },
    { kind: 'rule' },
  ]);
});

test('[B:rules] skips valid YAML front matter but treats other leading --- as rules', () => {
  assert.deepEqual(parseMarkdown('---\n"a:b": 1\ntitle: Hi\n---\n\nBody\n'), [{ kind: 'paragraph', text: 'Body' }]);
  assert.deepEqual(parseMarkdown('---\n\nBody\n\n---\n'), [
    { kind: 'rule' },
    { kind: 'paragraph', text: 'Body' },
    { kind: 'rule' },
  ]);
  assert.deepEqual(parseMarkdown('---\njust text\n---\n'), [
    { kind: 'rule' },
    { kind: 'heading', level: 2, text: 'just text' },
  ]);
});

test('[B:rules] keeps --- in a fence literal and makes a setext H2 under text', () => {
  assert.deepEqual(parseMarkdown('```\n---\n```\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(parseMarkdown('Title\n---\n'), [{ kind: 'heading', level: 2, text: 'Title' }]);
});

test('[B:rules] keeps the preceding list item when a later item is underlined', () => {
  assert.deepEqual(parseMarkdown('- first\n- second\n  ---\n'), [
    { kind: 'paragraph', text: '- first' },
    { kind: 'heading', level: 2, text: '- second' },
  ]);
});

test('[B:rules] treats a one-space dash line after a list item as a rule', () => {
  assert.deepEqual(parseMarkdown('- first\n- second\n ---\n'), [
    { kind: 'paragraph', text: '- first - second' },
    { kind: 'rule' },
  ]);
});

test('[B:rules] leaves list documents without underlines unchanged', () => {
  assert.deepEqual(parseMarkdown('- first\n- second\n'), [{ kind: 'paragraph', text: '- first - second' }]);
});

test('[B:rules] treats a marker-only blockquote line as a paragraph boundary before a rule', () => {
  assert.deepEqual(parseMarkdown('> text\n>\n> ---\n'), [
    { kind: 'paragraph', text: '> text' },
    { kind: 'rule' },
  ]);
});

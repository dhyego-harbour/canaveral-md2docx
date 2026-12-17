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

const RULE = { kind: 'thematicBreak' } as const;

test('[B:rules] reads ---, *** and ___ as rules, with trailing whitespace', () => {
  assert.deepEqual(parseMarkdown('---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('A\n\n***  \n\n___\n\nB\n'), [
    { kind: 'paragraph', text: 'A' },
    RULE,
    RULE,
    { kind: 'paragraph', text: 'B' },
  ]);
});

test('[B:rules] keeps --- literal in code fences and inline code', () => {
  assert.deepEqual(parseMarkdown('```\n---\n```\n\nUse `---` here\n'), [
    { kind: 'code', lines: ['---'] },
    { kind: 'paragraph', text: 'Use `---` here' },
  ]);
});

test('[B:rules] reads --- under a text line as a setext H2', () => {
  assert.deepEqual(parseMarkdown('Title\n---\n'), [{ kind: 'heading', level: 2, text: 'Title' }]);
  // An escaped pipe does not make a table row, so the line stays a setext heading.
  assert.deepEqual(parseMarkdown('Status \\| pending\n---\n'), [
    { kind: 'heading', level: 2, text: 'Status \\| pending' },
  ]);
  assert.deepEqual(parseMarkdown('Title\n***\n'), [{ kind: 'paragraph', text: 'Title' }, RULE]);
});

test('[B:rules] does not close a fence with mixed characters or open one with backticks in the info', () => {
  assert.deepEqual(parseMarkdown('```\n```~\n---\n```\n'), [{ kind: 'code', lines: ['```~', '---'] }]);
  assert.deepEqual(parseMarkdown('```example```\n\n---\n'), [
    { kind: 'paragraph', text: '```example```' },
    RULE,
  ]);
});

test('[B:rules] reads --- after a list item or blockquote line as a rule, not a setext H2', () => {
  assert.deepEqual(parseMarkdown('- item\n---\n'), [{ kind: 'paragraph', text: '- item' }, RULE]);
  assert.deepEqual(parseMarkdown('> text\n---\n'), [{ kind: 'paragraph', text: '> text' }, RULE]);
});

test('[B:rules] keeps a setext H2 when a non-interrupting ordered marker is a continuation line', () => {
  assert.deepEqual(parseMarkdown('Intro\n2. continuation\n---\n'), [
    { kind: 'heading', level: 2, text: 'Intro 2. continuation' },
  ]);
  assert.deepEqual(parseMarkdown('Intro\n1. item\n---\n'), [
    { kind: 'paragraph', text: 'Intro 1. item' },
    RULE,
  ]);
});

test('[B:rules] validates front matter with its YAML indentation intact', () => {
  assert.deepEqual(parseMarkdown('---\na: 1\n  b: 2\n---\nBody\n'), [
    RULE,
    { kind: 'heading', level: 2, text: 'a: 1 b: 2' },
    { kind: 'paragraph', text: 'Body' },
  ]);
  assert.deepEqual(parseMarkdown('---\nx:\n  a: 1\ny:\n  a: 2\n---\nBody\n'), [
    { kind: 'paragraph', text: 'Body' },
  ]);
});

test('[B:rules] reads a rule inside a list item and a blockquote', () => {
  assert.deepEqual(parseMarkdown('- ---\n\n> ---\n'), [RULE, RULE]);
});

test('[B:rules] skips YAML front matter but not a block that is not a mapping', () => {
  assert.deepEqual(parseMarkdown('---\ntitle: "a: b"\n"k: x": 1\n---\nBody\n'), [
    { kind: 'paragraph', text: 'Body' },
  ]);
  assert.deepEqual(parseMarkdown('---\njust text\n---\nBody\n'), [
    RULE,
    { kind: 'heading', level: 2, text: 'just text' },
    { kind: 'paragraph', text: 'Body' },
  ]);
});

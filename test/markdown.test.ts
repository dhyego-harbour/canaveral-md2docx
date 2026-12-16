import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMarkdown, splitTableRow } from '../src/markdown.ts';

test('[B:tables] parses a header, delimiter and body rows into a table block', () => {
  assert.deepEqual(parseMarkdown('| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n'), [
    { kind: 'table', header: ['A', 'B'], rows: [['1', '2'], ['3', '4']] },
  ]);
});

test('[B:tables] accepts rows without outer pipes, including one column', () => {
  assert.deepEqual(parseMarkdown('A | B\n--- | ---\n1 | 2\n'), [
    { kind: 'table', header: ['A', 'B'], rows: [['1', '2']] },
  ]);
  assert.deepEqual(parseMarkdown('| Name |\n| --- |\nApple\n'), [
    { kind: 'table', header: ['Name'], rows: [['Apple']] },
  ]);
});

test('[B:tables] turns an escaped pipe into a literal pipe inside a cell', () => {
  assert.deepEqual(splitTableRow('| x \\| y | z |'), ['x | y', 'z']);
  assert.deepEqual(parseMarkdown('| A | B |\n| --- | --- |\n| x \\| y | z |\n'), [
    { kind: 'table', header: ['A', 'B'], rows: [['x | y', 'z']] },
  ]);
});

test('[B:tables] pads short rows and drops extra cells', () => {
  assert.deepEqual(parseMarkdown('| A | B |\n| - | - |\n| 1 |\n| 1 | 2 | 3 |\n'), [
    { kind: 'table', header: ['A', 'B'], rows: [['1', ''], ['1', '2']] },
  ]);
});

test('[B:tables] keeps pipe lines without a valid delimiter row as a paragraph', () => {
  assert.deepEqual(parseMarkdown('| A | B |\n| nope | nope |\n'), [
    { kind: 'paragraph', text: '| A | B | | nope | nope |' },
  ]);
  assert.deepEqual(parseMarkdown('| A | B |\n| --- |\n'), [
    { kind: 'paragraph', text: '| A | B | | --- |' },
  ]);
});

test('[B:tables] ends the table at a blank line or a heading', () => {
  assert.deepEqual(parseMarkdown('| A |\n| - |\n| 1 |\n\nAfter.\n'), [
    { kind: 'table', header: ['A'], rows: [['1']] },
    { kind: 'paragraph', text: 'After.' },
  ]);
  assert.deepEqual(parseMarkdown('| A |\n| - |\n| 1 |\n## A | B\n'), [
    { kind: 'table', header: ['A'], rows: [['1']] },
    { kind: 'heading', level: 2, text: 'A | B' },
  ]);
});

test('[B:tables] ends the table at a block quote, list item, fence or rule', () => {
  for (const next of ['> After.', '- item', '1. item', '```', '***']) {
    const blocks = parseMarkdown(`| A | B |\n| --- | --- |\n| 1 | 2 |\n${next}\n`);
    assert.deepEqual(blocks[0], { kind: 'table', header: ['A', 'B'], rows: [['1', '2']] }, next);
    assert.equal(blocks.length, 2, next);
  }
});

test('[B:tables] keeps bare one-column body rows', () => {
  assert.deepEqual(parseMarkdown('A |\n--- |\nfoo\nbar\n'), [
    { kind: 'table', header: ['A'], rows: [['foo'], ['bar']] },
  ]);
});

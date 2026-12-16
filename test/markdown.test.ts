import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMarkdown, parseTable, splitRow } from '../src/markdown.ts';

const table = (header: string[], rows: string[][]) => ({ kind: 'table', header, rows });

test('[B:tables] parses a header, a delimiter row and body rows into a table', () => {
  const blocks = parseMarkdown('| Name | Qty |\n| --- | --- |\n| Apple | 3 |\n| Pear | 5 |\n');
  assert.deepEqual(blocks, [table(['Name', 'Qty'], [['Apple', '3'], ['Pear', '5']])]);
});

test('[B:tables] accepts a table without outer pipes', () => {
  const blocks = parseMarkdown('Name | Qty\n--- | ---\nApple | 3\n');
  assert.deepEqual(blocks, [table(['Name', 'Qty'], [['Apple', '3']])]);
});

test('[B:tables] reads an escaped pipe as a literal pipe in the cell', () => {
  assert.deepEqual(splitRow('| a\\|b | c |'), ['a|b', 'c']);
});

test('[B:tables] pads a short row with empty cells', () => {
  const blocks = parseMarkdown('| A | B | C |\n| - | - | - |\n| 1 |\n');
  assert.deepEqual(blocks, [table(['A', 'B', 'C'], [['1', '', '']])]);
});

test('[B:tables] drops the extra cells of a long row', () => {
  const blocks = parseMarkdown('| A | B |\n| - | - |\n| 1 | 2 | 3 | 4 |\n');
  assert.deepEqual(blocks, [table(['A', 'B'], [['1', '2']])]);
});

test('[B:tables] keeps pipe lines without a valid delimiter row as a paragraph', () => {
  assert.deepEqual(parseMarkdown('a | b\nc | d\n'), [{ kind: 'paragraph', text: 'a | b c | d' }]);
  assert.deepEqual(parseMarkdown('| a | b |\n| --- |\n'), [{ kind: 'paragraph', text: '| a | b | | --- |' }]);
});

test('[B:tables] ends the table at a blank line and keeps the next paragraph', () => {
  const blocks = parseMarkdown('| A |\n| - |\n| 1 |\n\nAfter.\n');
  assert.deepEqual(blocks, [table(['A'], [['1']]), { kind: 'paragraph', text: 'After.' }]);
});

test('[B:tables] ends the table at a heading even if it contains a pipe', () => {
  const blocks = parseMarkdown('| A |\n| - |\n| 1 |\n# Notes | Owner\n');
  assert.deepEqual(blocks, [table(['A'], [['1']]), { kind: 'heading', level: 1, text: 'Notes | Owner' }]);
});

test('[B:tables] keeps a single-cell body row without pipes in the table', () => {
  const blocks = parseMarkdown('| Name |\n| --- |\nApple\n');
  assert.deepEqual(blocks, [table(['Name'], [['Apple']])]);
});

test('[B:tables] does not start a table from zero-column or escaped-pipe-only lines', () => {
  assert.equal(parseTable(['|', '|'], 0), undefined);
  assert.equal(parseTable(['a\\|b', '---'], 0), undefined);
});

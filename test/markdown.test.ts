import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMarkdown } from '../src/markdown.ts';

test('[B:tables] parses a basic table and ignores alignment markers', () => {
  const blocks = parseMarkdown('| A | B |\n| :--- | ---: |\n| 1 | 2 |\n| 3 | 4 |\n');
  assert.deepEqual(blocks, [
    {
      kind: 'table',
      header: ['A', 'B'],
      rows: [
        ['1', '2'],
        ['3', '4'],
      ],
    },
  ]);
});

test('[B:tables] parses a table without outer pipes', () => {
  const blocks = parseMarkdown('A | B\n--- | ---\n1 | 2\n');
  assert.deepEqual(blocks, [{ kind: 'table', header: ['A', 'B'], rows: [['1', '2']] }]);
});

test('[B:tables] turns an escaped pipe into a literal pipe and keeps raw markers', () => {
  const blocks = parseMarkdown('| A | B |\n| - | - |\n| a\\|b | **c** |\n');
  assert.deepEqual(blocks, [{ kind: 'table', header: ['A', 'B'], rows: [['a|b', '**c**']] }]);
});

test('[B:tables] pads short rows and drops extra cells', () => {
  const blocks = parseMarkdown('| A | B |\n| - | - |\n| 1 |\n| 1 | 2 | 3 |\n');
  assert.deepEqual(blocks, [
    {
      kind: 'table',
      header: ['A', 'B'],
      rows: [
        ['1', ''],
        ['1', '2'],
      ],
    },
  ]);
});

test('[B:tables] keeps a pipe line without a valid delimiter row as a paragraph', () => {
  const blocks = parseMarkdown('| A | B |\n| x | y |\n');
  assert.deepEqual(blocks, [{ kind: 'paragraph', text: '| A | B | | x | y |' }]);
});

test('[B:tables] ends the table at a blank line and keeps the next paragraph', () => {
  const blocks = parseMarkdown('| A |\n| - |\n| 1 |\n\nAfter the table.\n');
  assert.deepEqual(blocks, [
    { kind: 'table', header: ['A'], rows: [['1']] },
    { kind: 'paragraph', text: 'After the table.' },
  ]);
});

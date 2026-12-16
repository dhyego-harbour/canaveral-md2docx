import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMarkdown } from '../src/markdown.ts';

test('[B:tables] parses a basic table', () => {
  const blocks = parseMarkdown('| A | B |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n');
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

test('[B:tables] ignores alignment markers in the delimiter row', () => {
  const blocks = parseMarkdown('| A | B | C |\n| :--- | :---: | ---: |\n| 1 | 2 | 3 |\n');
  assert.deepEqual(blocks, [{ kind: 'table', header: ['A', 'B', 'C'], rows: [['1', '2', '3']] }]);
});

test('[B:tables] parses a table without outer pipes', () => {
  const blocks = parseMarkdown('A | B\n--- | ---\n1 | 2\n');
  assert.deepEqual(blocks, [{ kind: 'table', header: ['A', 'B'], rows: [['1', '2']] }]);
});

test('[B:tables] turns an escaped pipe into a literal pipe', () => {
  const blocks = parseMarkdown('| A | B |\n| - | - |\n| a\\|b | c |\n');
  assert.deepEqual(blocks, [{ kind: 'table', header: ['A', 'B'], rows: [['a|b', 'c']] }]);
});

test('[B:tables] keeps raw inline markers in cells unchanged', () => {
  const blocks = parseMarkdown('| A | B |\n| - | - |\n| **b** | `c` |\n');
  assert.deepEqual(blocks, [{ kind: 'table', header: ['A', 'B'], rows: [['**b**', '`c`']] }]);
});

test('[B:tables] pads short rows with empty cells', () => {
  const blocks = parseMarkdown('| A | B |\n| - | - |\n| 1 |\n');
  assert.deepEqual(blocks, [{ kind: 'table', header: ['A', 'B'], rows: [['1', '']] }]);
});

test('[B:tables] drops extra cells from long rows', () => {
  const blocks = parseMarkdown('| A | B |\n| - | - |\n| 1 | 2 | 3 |\n');
  assert.deepEqual(blocks, [{ kind: 'table', header: ['A', 'B'], rows: [['1', '2']] }]);
});

test('[B:tables] treats a body line without a pipe as a padded one-cell row', () => {
  const blocks = parseMarkdown('| A | B |\n| - | - |\nonly one\n');
  assert.deepEqual(blocks, [{ kind: 'table', header: ['A', 'B'], rows: [['only one', '']] }]);
});

test('[B:tables] keeps a pipe line without a delimiter row as a paragraph', () => {
  const blocks = parseMarkdown('| A | B |\n| x | y |\n');
  assert.deepEqual(blocks, [{ kind: 'paragraph', text: '| A | B | | x | y |' }]);
});

test('[B:tables] rejects a delimiter row with a different cell count', () => {
  const blocks = parseMarkdown('| A | B |\n| --- |\n');
  assert.deepEqual(blocks, [{ kind: 'paragraph', text: '| A | B | | --- |' }]);
});

test('[B:tables] rejects a delimiter row with non-dash cells', () => {
  const blocks = parseMarkdown('| A | B |\n| --- | abc |\n');
  assert.deepEqual(blocks, [{ kind: 'paragraph', text: '| A | B | | --- | abc |' }]);
});

test('[B:tables] rejects a header and delimiter with zero cells', () => {
  const blocks = parseMarkdown('|\n|\n');
  assert.deepEqual(blocks, [{ kind: 'paragraph', text: '| |' }]);
});

test('[B:tables] ends the table at a blank line and keeps the next paragraph', () => {
  const blocks = parseMarkdown('| A |\n| - |\n| 1 |\n\nAfter the table.\n');
  assert.deepEqual(blocks, [
    { kind: 'table', header: ['A'], rows: [['1']] },
    { kind: 'paragraph', text: 'After the table.' },
  ]);
});

test('[B:tables] ends the table before a heading with no blank line between', () => {
  const blocks = parseMarkdown('| A | B |\n| - | - |\n| 1 | 2 |\n# Results | notes\n');
  assert.deepEqual(blocks, [
    { kind: 'table', header: ['A', 'B'], rows: [['1', '2']] },
    { kind: 'heading', level: 1, text: 'Results | notes' },
  ]);
});

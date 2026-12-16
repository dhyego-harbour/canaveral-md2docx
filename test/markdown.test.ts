import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMarkdown, splitRow } from '../src/markdown.ts';

const table = (header: string[], rows: string[][]) => ({ kind: 'table', header, rows });

test('[B:tables] parses a header, delimiter and body rows', () => {
  assert.deepEqual(parseMarkdown('| A | B |\n| --- | :-: |\n| 1 | 2 |\n| 3 | 4 |\n'), [
    table(['A', 'B'], [['1', '2'], ['3', '4']]),
  ]);
  assert.deepEqual(parseMarkdown('| A | B |\n| - | - |\n'), [table(['A', 'B'], [])]);
});

test('[B:tables] accepts rows without outer pipes', () => {
  assert.deepEqual(parseMarkdown('A | B\n--- | ---\n1 | 2\n'), [table(['A', 'B'], [['1', '2']])]);
});

test('[B:tables] turns an escaped pipe into a literal pipe, also at the end of a row', () => {
  assert.deepEqual(splitRow('| a \\| b | c |'), ['a | b', 'c']);
  assert.deepEqual(splitRow('a | b \\|'), ['a', 'b |']);
});

test('[B:tables] pads short rows and drops extra cells', () => {
  assert.deepEqual(parseMarkdown('| A | B | C |\n|---|---|---|\n| 1 |\n| 1 | 2 | 3 | 4 |\n'), [
    table(['A', 'B', 'C'], [['1', '', ''], ['1', '2', '3']]),
  ]);
});

test('[B:tables] ends the table at a pipe-less line or a block quote without a blank line', () => {
  assert.deepEqual(parseMarkdown('| A | B |\n| - | - |\n| 1 | 2 |\nTotals are rounded.\n'), [
    table(['A', 'B'], [['1', '2']]),
    { kind: 'paragraph', text: 'Totals are rounded.' },
  ]);
  assert.deepEqual(parseMarkdown('| A |\n| - |\n| 1 |\n> Forecast pending\n'), [
    table(['A'], [['1']]),
    { kind: 'paragraph', text: '> Forecast pending' },
  ]);
});

test('[B:tables] keeps a heading before a delimiter row and ignores escaped pipes as table syntax', () => {
  assert.deepEqual(parseMarkdown('## Revenue | Forecast\n--- | ---\n'), [
    { kind: 'heading', level: 2, text: 'Revenue | Forecast' },
    { kind: 'paragraph', text: '--- | ---' },
  ]);
  assert.deepEqual(parseMarkdown('A \\| B\n---\n'), [{ kind: 'paragraph', text: 'A \\| B ---' }]);
});

test('[B:tables] keeps pipe lines as a paragraph without a valid delimiter row', () => {
  assert.deepEqual(parseMarkdown('| a | b |\n| c | d |\n'), [{ kind: 'paragraph', text: '| a | b | | c | d |' }]);
  assert.deepEqual(parseMarkdown('| a | b |\n| --- |\n'), [{ kind: 'paragraph', text: '| a | b | | --- |' }]);
});

test('[B:tables] ends the table at a blank line or a heading', () => {
  assert.deepEqual(parseMarkdown('| A |\n| - |\n| 1 |\n\nAfter.\n'), [
    table(['A'], [['1']]),
    { kind: 'paragraph', text: 'After.' },
  ]);
  assert.deepEqual(parseMarkdown('| A | B |\n| - | - |\n| 1 | 2 |\n## Revenue | Forecast\n'), [
    table(['A', 'B'], [['1', '2']]),
    { kind: 'heading', level: 2, text: 'Revenue | Forecast' },
  ]);
});

test('[B:tables] starts a table directly after paragraph text', () => {
  assert.deepEqual(parseMarkdown('Intro\n| A |\n| - |\n| 1 |\n'), [
    { kind: 'paragraph', text: 'Intro' },
    table(['A'], [['1']]),
  ]);
});

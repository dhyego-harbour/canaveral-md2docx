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

const RULE = { kind: 'thematicBreak' };

test('[B:horizontal-rules] parses ---, *** and ___ as rules between paragraphs', () => {
  for (const mark of ['---', '***', '___', '- - -', '---  ']) {
    assert.deepEqual(parseMarkdown(`One\n\n${mark}\n\nTwo\n`), [
      { kind: 'paragraph', text: 'One' },
      RULE,
      { kind: 'paragraph', text: 'Two' },
    ]);
  }
  assert.deepEqual(parseMarkdown('---\n'), [RULE]);
});

test('[B:horizontal-rules] keeps --- literal in code fences and inline code', () => {
  assert.deepEqual(parseMarkdown('```\n---\n  ---  \n```\n'), [{ kind: 'code', lines: ['---', '  ---  '] }]);
  assert.deepEqual(parseMarkdown('Use `---` here\n'), [{ kind: 'paragraph', text: 'Use `---` here' }]);
  // A longer fence is not closed by a shorter or different one.
  assert.deepEqual(parseMarkdown('````\n```\n---\n~~~\n````\n'), [
    { kind: 'code', lines: ['```', '---', '~~~'] },
  ]);
  assert.deepEqual(parseMarkdown('> ```\n> ---\n> ```\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(parseMarkdown('- ```\n  ---\n  ```\n'), [{ kind: 'code', lines: ['---'] }]);
});

test('[B:horizontal-rules] treats --- under a plain text line as a setext H2 and leaves === alone', () => {
  assert.deepEqual(parseMarkdown('Title\n---\n'), [{ kind: 'heading', level: 2, text: 'Title' }]);
  assert.deepEqual(parseMarkdown('Title\n===\n'), [{ kind: 'paragraph', text: 'Title ===' }]);
  assert.deepEqual(parseMarkdown('- item\n---\n'), [{ kind: 'paragraph', text: '- item' }, RULE]);
});

test('[B:horizontal-rules] finds rules inside a list item and a blockquote', () => {
  assert.deepEqual(parseMarkdown('- ***\n'), [RULE]);
  assert.deepEqual(parseMarkdown('> ---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('>   ---\n'), [RULE]);
});

test('[B:horizontal-rules] reads four spaces of indentation as code, not a rule', () => {
  assert.deepEqual(parseMarkdown('    ---\n'), [{ kind: 'code', lines: ['---'] }]);
});

test('[B:horizontal-rules] does not treat front matter delimiters as rules', () => {
  assert.deepEqual(parseMarkdown('---\ntitle: x\n---\n\nBody\n'), [{ kind: 'paragraph', text: 'Body' }]);
  assert.deepEqual(parseMarkdown('---\n\nBody\n'), [RULE, { kind: 'paragraph', text: 'Body' }]);
  assert.deepEqual(parseMarkdown('---\n\nText: [unfinished\n\n---\n\nAfter\n'), [
    RULE,
    { kind: 'paragraph', text: 'Text: [unfinished' },
    RULE,
    { kind: 'paragraph', text: 'After' },
  ]);
  // An indented --- inside a block scalar does not end the front matter.
  assert.deepEqual(parseMarkdown('---\nnote: |\n  ---\n  more\n---\nBody\n'), [{ kind: 'paragraph', text: 'Body' }]);
});

test('[B:horizontal-rules] checks front matter as a whole block', () => {
  assert.deepEqual(parseMarkdown('---\nText: [unfinished\n\n---\n\nAfter\n'), [
    RULE,
    { kind: 'paragraph', text: 'Text: [unfinished' },
    RULE,
    { kind: 'paragraph', text: 'After' },
  ]);
  assert.deepEqual(parseMarkdown('---\n\ntitle: x\n---\n\nBody\n'), [{ kind: 'paragraph', text: 'Body' }]);
});

test('[B:horizontal-rules] finds fences opened inside a list item on a continuation line', () => {
  assert.deepEqual(parseMarkdown('- item\n\n    ```\n  ---\n    ```\n'), [
    { kind: 'paragraph', text: '- item' },
    { kind: 'code', lines: ['---'] },
  ]);
});

test('[B:horizontal-rules] keeps tabs literal in fenced code', () => {
  assert.deepEqual(parseMarkdown('```\n\t---\n```\n'), [{ kind: 'code', lines: ['\t---'] }]);
});

test('[B:horizontal-rules] compares a setext underline with the list content offset', () => {
  assert.deepEqual(parseMarkdown('10. item\n  ---\n'), [{ kind: 'paragraph', text: '10. item' }, RULE]);
  assert.deepEqual(parseMarkdown('10. item\n    ---\n'), [{ kind: 'heading', level: 2, text: 'item' }]);
});

test('[B:horizontal-rules] leaves other indented lines to the heading matcher', () => {
  assert.deepEqual(parseMarkdown('    # Heading\n'), [{ kind: 'heading', level: 1, text: 'Heading' }]);
});

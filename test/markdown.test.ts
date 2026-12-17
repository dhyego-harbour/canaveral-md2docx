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
  assert.deepEqual(parseMarkdown('a | b\n---\n'), [{ kind: 'heading', level: 2, text: 'a | b' }]);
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

test('[B:horizontal-rules] reads ---, *** and ___ as rules between paragraphs', () => {
  for (const mark of ['---', '***', '___', '---  ', '- - -']) {
    assert.deepEqual(parseMarkdown(`One\n\n${mark}\n\nTwo\n`), [
      { kind: 'paragraph', text: 'One' },
      RULE,
      { kind: 'paragraph', text: 'Two' },
    ]);
  }
  assert.deepEqual(parseMarkdown('---\n'), [RULE]);
});

test('[B:horizontal-rules] keeps --- under a text line as a setext H2', () => {
  assert.deepEqual(parseMarkdown('Title\n---\n'), [{ kind: 'heading', level: 2, text: 'Title' }]);
});

test('[B:horizontal-rules] keeps --- in a code fence or inline code literal', () => {
  assert.deepEqual(parseMarkdown('```\n---\n```\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(parseMarkdown('Use `---` here\n'), [{ kind: 'paragraph', text: 'Use `---` here' }]);
});

test('[B:horizontal-rules] reads a rule inside a list item or blockquote', () => {
  assert.deepEqual(parseMarkdown('- ---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('> ---\n'), [RULE]);
  assert.deepEqual(parseMarkdown('1. ---\n'), [RULE]);
});

test('[B:horizontal-rules] skips valid YAML front matter but not other leading --- blocks', () => {
  assert.deepEqual(parseMarkdown('---\n"a:b": 1\ntitle: Hi\n---\n\nBody\n'), [{ kind: 'paragraph', text: 'Body' }]);
  assert.deepEqual(parseMarkdown('---\nnot: [valid\n---\n\nBody\n'), [
    RULE,
    { kind: 'heading', level: 2, text: 'not: [valid' },
    { kind: 'paragraph', text: 'Body' },
  ]);
  assert.deepEqual(parseMarkdown('---\n\nText\n\n---\n'), [RULE, { kind: 'paragraph', text: 'Text' }, RULE]);
  assert.deepEqual(parseMarkdown('---\n!!timestamp 2024-01-01\n---\n\nBody\n'), [
    RULE,
    { kind: 'heading', level: 2, text: '!!timestamp 2024-01-01' },
    { kind: 'paragraph', text: 'Body' },
  ]);
});

test('[B:horizontal-rules] closes a fence only with a matching, long enough marker', () => {
  assert.deepEqual(parseMarkdown('````\n```\n---\n````\n'), [{ kind: 'code', lines: ['```', '---'] }]);
  assert.deepEqual(parseMarkdown('~~~\n```\n---\n~~~\n'), [{ kind: 'code', lines: ['```', '---'] }]);
  assert.deepEqual(parseMarkdown('```\n--- ```\n---\n```\n'), [{ kind: 'code', lines: ['--- ```', '---'] }]);
});

test('[B:horizontal-rules] does not read an inline code span as a fence', () => {
  assert.deepEqual(parseMarkdown('```---```\n\nNext\n'), [
    { kind: 'paragraph', text: '```---```' },
    { kind: 'paragraph', text: 'Next' },
  ]);
});

test('[B:horizontal-rules] reads fences and setext headings inside a blockquote or list item', () => {
  assert.deepEqual(parseMarkdown('> ```\n> ---\n> ```\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(parseMarkdown('- ```\n  ---\n  ```\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(parseMarkdown('> Title\n> ---\n'), [{ kind: 'heading', level: 2, text: 'Title' }]);
  assert.deepEqual(parseMarkdown('- item\n  ---\n'), [{ kind: 'heading', level: 2, text: 'item' }]);
});

test('[B:horizontal-rules] reads --- after a list item or quote as a rule, not a heading', () => {
  assert.deepEqual(parseMarkdown('- item\n---\n'), [{ kind: 'paragraph', text: '- item' }, RULE]);
  assert.deepEqual(parseMarkdown('> quote\n\n---\n'), [{ kind: 'paragraph', text: '> quote' }, RULE]);
});

test('[B:horizontal-rules] keeps setext H2 when the text has an escaped pipe or a pipe in code', () => {
  assert.deepEqual(parseMarkdown('Status \\| pending\n---\n'), [
    { kind: 'heading', level: 2, text: 'Status \\| pending' },
  ]);
  assert.deepEqual(parseMarkdown('Use `a|b`\n---\n'), [{ kind: 'heading', level: 2, text: 'Use `a|b`' }]);
});

test('[B:horizontal-rules] treats an indented --- as text, not a rule', () => {
  assert.deepEqual(parseMarkdown('Text\n\n    ---\n'), [
    { kind: 'paragraph', text: 'Text' },
    { kind: 'paragraph', text: '---' },
  ]);
  assert.deepEqual(parseMarkdown('- item\n\n      ---\n'), [
    { kind: 'paragraph', text: '- item' },
    { kind: 'paragraph', text: '---' },
  ]);
});

test('[B:horizontal-rules] keeps ordinary text that looks like a marker, and container markers on paragraphs', () => {
  assert.deepEqual(parseMarkdown('-5\n**bold**\n1.5\n'), [{ kind: 'paragraph', text: '-5 **bold** 1.5' }]);
  assert.deepEqual(parseMarkdown('- first\n- second\n'), [{ kind: 'paragraph', text: '- first - second' }]);
  assert.deepEqual(parseMarkdown('> a\n> b\n'), [{ kind: 'paragraph', text: '> a > b' }]);
});

test('[B:horizontal-rules] handles a tab after a quote marker before a fence', () => {
  assert.deepEqual(parseMarkdown('>\t```\n> ---\n> ```\n'), [{ kind: 'code', lines: ['---'] }]);
});

test('[B:horizontal-rules] reads --- after indented code as a rule', () => {
  assert.deepEqual(parseMarkdown('    code\n---\n'), [{ kind: 'paragraph', text: 'code' }, RULE]);
});

test('[B:horizontal-rules] counts tab stops inside a list item', () => {
  assert.deepEqual(parseMarkdown('-\titem\n\n\t  ---\n'), [{ kind: 'paragraph', text: '-\titem' }, RULE]);
});

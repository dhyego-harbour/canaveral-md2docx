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
  assert.deepEqual(parseMarkdown('---\n\ntitle: x\n---\n\nBody\n'), [{ kind: 'paragraph', text: 'Body' }]);
});

test('[B:horizontal-rules] validates the whole front matter block as YAML', () => {
  for (const key of ['"a:b": 1', '"a: b": 1', "'a:b': 1", 'a:b: 1', 'list: ["x", \'y\']']) {
    assert.deepEqual(parseMarkdown(`---\n${key}\n---\nBody\n`), [{ kind: 'paragraph', text: 'Body' }]);
  }
  assert.deepEqual(parseMarkdown('---\ntitle: "unterminated\n---\nBody\n'), [
    RULE,
    { kind: 'heading', level: 2, text: 'title: "unterminated' },
    { kind: 'paragraph', text: 'Body' },
  ]);
  assert.deepEqual(parseMarkdown('---\ntitle: "a" b\n---\n\nBody\n'), [
    RULE,
    { kind: 'heading', level: 2, text: 'title: "a" b' },
    { kind: 'paragraph', text: 'Body' },
  ]);
});

test('[B:horizontal-rules] finds a rule on a list continuation line at the content offset', () => {
  assert.deepEqual(parseMarkdown('10. item\n\n    ---\n'), [{ kind: 'paragraph', text: '10. item' }, RULE]);
});

test('[B:horizontal-rules] treats a quote-only line as blank', () => {
  assert.deepEqual(parseMarkdown('> text\n>\n> ---\n'), [{ kind: 'paragraph', text: '> text >' }, RULE]);
  assert.deepEqual(parseMarkdown('> text\n>\nmore\n'), [{ kind: 'paragraph', text: '> text > more' }]);
});

test('[B:horizontal-rules] finds a fence in a list item inside a blockquote', () => {
  assert.deepEqual(parseMarkdown('> - item\n>     ```\n>   ---\n>     ```\n'), [
    { kind: 'paragraph', text: '> - item' },
    { kind: 'code', lines: ['---'] },
  ]);
});

test('[B:horizontal-rules] keeps a setext candidate inside its container', () => {
  assert.deepEqual(parseMarkdown('Outside\n> Quoted\n---\n'), [
    { kind: 'paragraph', text: 'Outside > Quoted' },
    RULE,
  ]);
  assert.deepEqual(parseMarkdown('Outside\n> Quoted\n'), [{ kind: 'paragraph', text: 'Outside > Quoted' }]);
  assert.deepEqual(parseMarkdown('Outside\n> Quoted\n> ---\n'), [
    { kind: 'paragraph', text: 'Outside' },
    { kind: 'heading', level: 2, text: 'Quoted' },
  ]);
});

test('[B:horizontal-rules] underlines only the sibling list item that holds the dashes', () => {
  assert.deepEqual(parseMarkdown('- First\n- Second\n  ---\n'), [
    { kind: 'paragraph', text: '- First' },
    { kind: 'heading', level: 2, text: 'Second' },
  ]);
  assert.deepEqual(parseMarkdown('- First\n- Second\n---\n'), [{ kind: 'paragraph', text: '- First - Second' }, RULE]);
});

test('[B:horizontal-rules] reads front matter as a full YAML mapping', () => {
  const body = [{ kind: 'paragraph', text: 'Body' }];
  for (const yaml of ['{title: x}', 'title: x\ntags:\n  - a\n  - b', 'a:\n- x\n- y: 1\n  z: 2', 'a: >-\n  folded\n  text\nb: &id 1', 'a: [1,\n  2]\n# note']) {
    assert.deepEqual(parseMarkdown(`---\n${yaml}\n---\nBody\n`), body, yaml);
  }
  for (const yaml of ['title: [1, 2}', 'title: {a: 1]', 'a: b: c', 'a: 1\na: 2', 'a: 1\n  b: 2', '- a\n- b', 'just text', 'a: "\\q"']) {
    assert.deepEqual(parseMarkdown(`---\n${yaml}\n---\nBody\n`)[0], RULE, yaml);
  }
});

test('[B:horizontal-rules] reads a tab after a list marker', () => {
  assert.deepEqual(parseMarkdown('-\t***\n'), [RULE]);
  assert.deepEqual(parseMarkdown('1.\t---\n'), [RULE]);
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

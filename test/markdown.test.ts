import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseMarkdown, splitRow, type Block } from '../src/markdown.ts';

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

const RULE = { kind: 'rule' } as const;
const h2 = (text: string): Block => ({ kind: 'heading', level: 2, text });
const para = (text: string): Block => ({ kind: 'paragraph', text });

test('[B:rules] parses ---, ***, ___ and spaced variants as rules, with trailing whitespace', () => {
  assert.deepEqual(parseMarkdown('---\n\n***\n\n___\n\n- - -\n\n---  \n\n***\t\n'), Array(6).fill(RULE));
});

test('[B:rules] parses a rule between paragraphs', () => {
  assert.deepEqual(parseMarkdown('One\n\n---\n\nTwo\n'), [para('One'), RULE, para('Two')]);
});

test('[B:rules] skips valid YAML front matter but treats other leading --- as rules', () => {
  assert.deepEqual(parseMarkdown('---\n"a:b": 1\ntitle: Hi\n---\n\nBody\n'), [para('Body')]);
  assert.deepEqual(parseMarkdown('---\n\nBody\n\n---\n'), [RULE, para('Body'), RULE]);
  assert.deepEqual(parseMarkdown('---\njust text\n---\n'), [RULE, h2('just text')]);
});

test('[B:rules] parses front matter YAML with its original indentation', () => {
  assert.deepEqual(parseMarkdown('---\ntitle: |\n  Hello\n---\nBody\n'), [para('Body')]);
  // Trimming the lines would make this a valid mapping and swallow the content.
  assert.deepEqual(parseMarkdown('---\na:\n    b: 1\n  c: 2\n---\nBody\n'), [RULE, h2('a: b: 1 c: 2'), para('Body')]);
});

test('[B:rules] keeps --- literal in fences and inline code, and in quoted and listed fences', () => {
  assert.deepEqual(parseMarkdown('```\n---\n```\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(parseMarkdown('> ```\n> ---\n> ```\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(parseMarkdown('- ```\n  ---\n  ```\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(parseMarkdown('Use `---` here\n'), [para('Use `---` here')]);
});

test('[B:rules] does not open a fence on an inline code span', () => {
  assert.deepEqual(parseMarkdown('```---```\n\nText\n\n---\n'), [para('```---```'), para('Text'), RULE]);
});

test('[B:rules] makes --- under text a setext H2, also inside a quote', () => {
  assert.deepEqual(parseMarkdown('Title\n---\n'), [h2('Title')]);
  assert.deepEqual(parseMarkdown('> Title\n> ---\n'), [h2('> Title')]);
  assert.deepEqual(parseMarkdown('Status \\| pending\n---\n'), [h2('Status \\| pending')]);
  assert.deepEqual(parseMarkdown('Intro\n> Title\n> ---\n'), [para('Intro'), h2('> Title')]);
});

test('[B:rules] keeps a rule outside a list item after its continuation paragraph', () => {
  assert.deepEqual(parseMarkdown('- item\n\n  More text\n---\n'), [para('- item'), para('More text'), RULE]);
});

test('[B:rules] makes --- after indented code a rule, not a setext H2', () => {
  assert.deepEqual(parseMarkdown('    literal\n---\n'), [{ kind: 'code', lines: ['literal'] }, RULE]);
});

test('[B:rules] treats --- outside the quote of the text above as a rule', () => {
  assert.deepEqual(parseMarkdown('> Title\n---\n'), [para('> Title'), RULE]);
});

test('[B:rules] measures list underline indentation in columns from the item content', () => {
  assert.deepEqual(parseMarkdown('- first\n- second\n  ---\n'), [para('- first'), h2('- second')]);
  assert.deepEqual(parseMarkdown('- item\n\t---\n'), [h2('- item')]);
  assert.deepEqual(parseMarkdown('1. item\n  ---\n'), [para('1. item'), RULE]);
  assert.deepEqual(parseMarkdown('1. item\n   ---\n'), [h2('1. item')]);
  assert.deepEqual(parseMarkdown('- first\n- second\n ---\n'), [para('- first - second'), RULE]);
});

test('[B:rules] parses a rule inside a list item or a blockquote', () => {
  assert.deepEqual(parseMarkdown('- item\n\n  ---\n'), [para('- item'), RULE]);
  assert.deepEqual(parseMarkdown('> text\n>\n> ---\n'), [para('> text'), RULE]);
});

test('[B:rules] does not treat a four-space indented --- as a rule', () => {
  assert.deepEqual(parseMarkdown('    ---\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(parseMarkdown('Title\n    ---\n'), [para('Title ---')]);
});

test('[B:rules] keeps a rule at the ordered item content column after a blank line', () => {
  assert.deepEqual(parseMarkdown('10. item\n\n    ---\n'), [para('10. item'), { kind: 'rule' }]);
});

test('[B:rules] does not close a top-level fence on a quoted fence line', () => {
  const lines = ['> ```', '---'];
  assert.deepEqual(parseMarkdown('```\n> ```\n---\n```\n'), [{ kind: 'code', lines }]);
});

test('[B:rules] makes --- under a quoted list item a rule, not a setext H2', () => {
  assert.deepEqual(parseMarkdown('> - item\n> ---\n'), [para('> - item'), { kind: 'rule' }]);
});

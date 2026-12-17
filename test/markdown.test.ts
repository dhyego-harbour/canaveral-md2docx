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

const kinds = (md: string): string[] => parseMarkdown(md).map((b) => b.kind);

test('[B:horizontal-rules] ---, *** and ___ are thematic breaks, also in lists and blockquotes', () => {
  assert.deepEqual(kinds('---\n'), ['thematicBreak']);
  assert.deepEqual(kinds('One\n\n---\n\nTwo\n'), ['paragraph', 'thematicBreak', 'paragraph']);
  assert.deepEqual(kinds('One\n\n***\n\n___\n'), ['paragraph', 'thematicBreak', 'thematicBreak']);
  assert.deepEqual(kinds('One\n***\nTwo\n'), ['paragraph', 'thematicBreak', 'paragraph']);
  assert.deepEqual(kinds('* ---\n'), ['thematicBreak']);
  assert.deepEqual(kinds('> ---\n'), ['thematicBreak']);
  assert.deepEqual(kinds('> 1. + ---\n'), ['thematicBreak']);
  assert.deepEqual(kinds('- > ***\n'), ['thematicBreak']);
});

test('[B:horizontal-rules] --- under a text line is a setext H2', () => {
  assert.deepEqual(parseMarkdown('Title\n---\n'), [{ kind: 'heading', level: 2, text: 'Title' }]);
  assert.deepEqual(parseMarkdown('> Title\n> ---\n'), [{ kind: 'heading', level: 2, text: 'Title' }]);
  assert.deepEqual(kinds('> Title\n---\n'), ['paragraph', 'thematicBreak']);
});

test('[B:horizontal-rules] a rule ends a list and a blank quote line ends a quoted paragraph', () => {
  assert.deepEqual(kinds('- item\n---\n'), ['paragraph', 'thematicBreak']);
  assert.deepEqual(parseMarkdown('- item\n  ---\n'), [{ kind: 'heading', level: 2, text: 'item' }]);
  assert.deepEqual(kinds('> Above\n>\n> ---\n>\n> Below\n'), ['paragraph', 'thematicBreak', 'paragraph']);
});

test('[B:horizontal-rules] a quote after a text line keeps its marker unless a --- underlines it', () => {
  assert.deepEqual(parseMarkdown('Before\n> Quoted\n'), [{ kind: 'paragraph', text: 'Before > Quoted' }]);
  assert.deepEqual(parseMarkdown('Before\n> Title\n> ---\n'), [
    { kind: 'paragraph', text: 'Before' },
    { kind: 'heading', level: 2, text: 'Title' },
  ]);
});

test('[B:horizontal-rules] an indented --- is not a rule and code keeps its literal characters', () => {
  assert.deepEqual(kinds('    ---\n'), ['paragraph']);
  assert.deepEqual(kinds('Text\n\n   ---   \n'), ['paragraph', 'thematicBreak']);
  assert.deepEqual(parseMarkdown('```\n  ---\n> ---\n> ```\n---\n```\n'), [
    { kind: 'code', lines: ['  ---', '> ---', '> ```', '---'] },
  ]);
});

test('[B:horizontal-rules] a fence ends with its list item', () => {
  assert.deepEqual(kinds('- ~~~\n  code\n\n---\n'), ['code', 'thematicBreak']);
});

test('[B:horizontal-rules] a fence opened on a list continuation line ends with its item', () => {
  assert.deepEqual(parseMarkdown('- item\n\n  ~~~\n  code\n\n---\n'), [
    { kind: 'paragraph', text: '- item' },
    { kind: 'code', lines: ['code'] },
    { kind: 'thematicBreak' },
  ]);
});

test('[B:horizontal-rules] a code span keeps a multiline ---', () => {
  assert.deepEqual(parseMarkdown('Use `first\n---\nlast` here\n'), [
    { kind: 'paragraph', text: 'Use `first --- last` here' },
  ]);
  assert.deepEqual(kinds('Use ` tick\n---\n'), ['heading']);
});

test('[B:horizontal-rules] a backslash before a backtick is literal inside a code span', () => {
  assert.deepEqual(parseMarkdown('Use `first\\\n---\nlast\\` here\n'), [
    { kind: 'paragraph', text: 'Use `first\\ --- last\\` here' },
  ]);
});

test('[B:horizontal-rules] a --- under the second list item underlines only that item', () => {
  assert.deepEqual(parseMarkdown('- first\n- second\n  ---\n'), [
    { kind: 'paragraph', text: '- first' },
    { kind: 'heading', level: 2, text: 'second' },
  ]);
});

test('[B:horizontal-rules] a bare list marker after a text line stays in the paragraph', () => {
  assert.deepEqual(parseMarkdown('Before\n+\nAfter\n'), [{ kind: 'paragraph', text: 'Before + After' }]);
});

test('[B:horizontal-rules] --- inside a code fence stays literal', () => {
  assert.deepEqual(parseMarkdown('```\n---\n```\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(parseMarkdown('Use `---` here\n'), [{ kind: 'paragraph', text: 'Use `---` here' }]);
  assert.deepEqual(parseMarkdown('> ```\n> ---\n> ```\n'), [{ kind: 'code', lines: ['---'] }]);
  assert.deepEqual(kinds('```\n---\n```~\n---\n```\n'), ['code']);
  assert.deepEqual(kinds('````\n---\n```\n---\n````\n'), ['code']);
  assert.deepEqual(kinds('~~~\n---\n```\n---\n~~~\n---\n'), ['code', 'thematicBreak']);
});

test('[B:front-matter] a leading YAML mapping block is not a rule', () => {
  assert.deepEqual(kinds('---\ntitle: Report\n---\n\nBody\n'), ['paragraph']);
  assert.deepEqual(kinds('---\n"a: b": c\nlist:\n  - x\n---\nBody\n'), ['paragraph']);
  assert.deepEqual(kinds('---\n{"a: b": c}\n---\nBody\n'), ['paragraph']);
  assert.deepEqual(kinds('---\ntags: [a, "b: c"]\nnote: |\n  x: y\n---\nBody\n'), ['paragraph']);
});

test('[B:front-matter] explicit keys are a valid mapping', () => {
  assert.deepEqual(kinds('---\n? title\n: Report\n---\nBody\n'), ['paragraph']);
});

test('[B:front-matter] an anchor on the root mapping is valid', () => {
  assert.deepEqual(kinds('---\n&metadata\ntitle: Report\n---\nBody\n'), ['paragraph']);
});

test('[B:front-matter] an invalid escape keeps CommonMark meaning', () => {
  assert.deepEqual(kinds('---\ntitle: "bad\\q"\n---\nBody\n'), ['thematicBreak', 'heading', 'paragraph']);
});

test('[B:front-matter] a repeated key keeps CommonMark meaning', () => {
  assert.deepEqual(kinds('---\na: 1\n"a": 2\n---\nBody\n'), ['thematicBreak', 'heading', 'paragraph']);
});

test('[B:front-matter] a repeated key in a flow mapping keeps CommonMark meaning', () => {
  assert.deepEqual(kinds('---\nm: {a: 1, a: 2}\n---\nBody\n'), ['thematicBreak', 'heading', 'paragraph']);
});

test('[B:front-matter] an undefined alias keeps CommonMark meaning', () => {
  assert.deepEqual(kinds('---\ntitle: *missing\n---\nBody\n'), ['thematicBreak', 'heading', 'paragraph']);
});

test('[B:front-matter] a leading block that is invalid YAML keeps CommonMark meaning', () => {
  assert.deepEqual(kinds('---\ntitle: [\n---\nBody\n'), ['thematicBreak', 'heading', 'paragraph']);
  assert.deepEqual(kinds('---\ntitle: a: b\n---\nBody\n'), ['thematicBreak', 'heading', 'paragraph']);
  assert.deepEqual(kinds('---\ntitle: "open\n---\nBody\n'), ['thematicBreak', 'heading', 'paragraph']);
});

test('[B:front-matter] a leading block that is not a YAML mapping keeps CommonMark meaning', () => {
  assert.deepEqual(kinds('---\njust some text\n---\n'), ['thematicBreak', 'heading']);
  assert.deepEqual(kinds('---\n---\n'), ['thematicBreak', 'thematicBreak']);
  assert.deepEqual(kinds('Intro\n\n---\ntitle: Report\n---\n'), ['paragraph', 'thematicBreak', 'heading']);
});

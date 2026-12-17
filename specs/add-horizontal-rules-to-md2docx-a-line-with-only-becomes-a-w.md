# Feature Spec: Horizontal Rules in md2docx

## Summary
Add support for Markdown horizontal rules to md2docx. A line containing only `---` is converted into a horizontal line in the generated Word (.docx) document.

## Goals
- Recognize a standalone `---` line as a thematic break.
- Emit a visible horizontal line in the DOCX output that renders consistently in Word.

## Non-Goals
- Changing how other block elements (headings, lists, code blocks) are parsed.
- Custom styling options for the rule (color, thickness) in this iteration.

## Behavior
- Input: a line that is exactly `---` (optionally with trailing whitespace), surrounded by blank lines or adjacent to other blocks.
- Output: a paragraph with a bottom border (single line, full text width) and minimal spacing before and after.
- `---` inside fenced code blocks or inline code stays literal text.
- YAML front matter delimiters at the very start of a file are not treated as rules (if front matter is supported).
- A `---` directly beneath a text line is a setext H2 in CommonMark; see open questions.

## Implementation Notes
- Add a `thematicBreak` case to the Markdown-to-DOCX node mapping in the converter.
- Implement as an empty paragraph with a bottom border using the `docx` library's paragraph border API (or the equivalent in the existing DOCX writer).
- Add unit tests: standalone rule, rule between paragraphs, rule in code fence, rule after a text line, rule inside a list item/blockquote.
- Add a sample to the README or fixtures showing the feature.

## Acceptance Criteria
- Converting a document with `---` between two paragraphs yields a DOCX with a bordered empty paragraph between them.
- Code-fenced `---` is unchanged.
- Existing tests continue to pass; new tests cover the cases above.

## Open Questions
See the questions list for items a reviewer must settle before implementation.

## Clarifications

How the people who own this spec read it, answered when the reviewers read it differently. Each binds like the rest of the spec.

1. A leading `---` block is front matter only if the entire block between the delimiters parses as valid YAML mapping content, including quoted keys containing colons, and otherwise the delimiters are treated as rules (or a setext H2 per CommonMark).

2. A leading `---` block is front matter only if the whole text between the delimiters parses as a valid YAML mapping with a standard YAML parser; otherwise the opening `---` is handled as an ordinary rule or setext marker.

3. Indentation before `---` is measured in CommonMark columns, where a tab advances to the next tab stop of four, so `- item\n\t---\n` continues the list item and the `---` is a setext underline producing an H2 inside that item.

4. Only the common cases are required: a `---` on its own line in a plain list item or blockquote becomes a rule and one beneath a text line becomes an H2, while unusual layouts (shifted quote markers, empty list markers, a marker followed by five or more spaces) are not required to match CommonMark.

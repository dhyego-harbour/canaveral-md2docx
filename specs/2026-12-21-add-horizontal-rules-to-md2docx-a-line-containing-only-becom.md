# Feature spec: Horizontal rules in md2docx

## Summary

A line containing only `---` in the Markdown input becomes a horizontal line in the generated `.docx`. This follows the repository's extension recipe: one new `Block` member plus one `render` case.

## Behavior

- A line whose content is exactly `---` (optionally with trailing whitespace) is parsed as a rule block.
- In Word it appears as an empty paragraph with a bottom border, spanning the text width.
- Rules may appear between any other blocks (headings, paragraphs) and at the start or end of the document.
- Lines such as `----`, `--- text`, `***` and `___` are not covered by this change and keep their current behavior (see open questions).

## Design

### `src/markdown.ts`

- Add a member to `Block`, for example `{ kind: "rule" }`.
- In `parseMarkdown`, recognise the rule line with an early return, before paragraph accumulation, so it also ends a running paragraph.

### `src/convert.ts`

- Add one `case "rule"` to `render`, returning a `Paragraph` with a bottom `border` (single style, small size, neutral color) and no text.
- `render` keeps its `Paragraph` return type. Widening to `Paragraph | Table` is the tables feature, not this one.

### Tests: `test/convert.test.ts`

- Search first for an existing test that covers this. Add one new tagged test: `[B:horizontal-rules] converts --- to a horizontal line`.
- Build the docx, unzip it with `jszip`, and assert that `word/document.xml` contains a paragraph border (`<w:pBdr>` with `<w:bottom`) for the rule.
- Add a second assertion only if the decision on paragraph-adjacent `---` below creates a distinct way to break the rule, with its own tag and unique title.

### Sample: `samples/horizontal-rules.md`

- A small synthetic file: a heading, a paragraph, `---`, another paragraph. No emails, tokens or ids.
- The canary renders it to `reports/docx/horizontal-rules.docx` in Wordbox.

## Constraints from AGENTS.md

- Strict TypeScript, erasable syntax only, `.ts` import extensions, `import type` for types, no `any`, no lint disables.
- No tool config, `package.json` scripts, or protected paths (`scripts/`, `specs/`, `canaveral/`, `.github/`, `tsconfig*.json`) are changed. No new dependencies.
- Files stay under 400 lines.
- Commit as `feat: add horizontal rules`, with the harness attribution lines.

## Out of scope

- Tables, `***` and `___` rules, and styling options such as color, thickness or alignment.
- Any change to the canary render script.

## Acceptance

- `pnpm test` passes, including the new tagged test.
- The factory gate passes: type check, lint, tag and uniqueness checks.
- `node src/cli.ts samples/horizontal-rules.md /tmp/out.docx` produces a file that shows a horizontal line in Word.
- PR notes list the tests added and the sample, and state that no protected path was touched.

## Answers

1. The repo already renders ---, *** and ___ as rules. What should this change do? Keep current behavior and add only what is missing
2. Which sample should the canary use for horizontal rules? Reuse samples/horizontal-rule.md and add no new sample

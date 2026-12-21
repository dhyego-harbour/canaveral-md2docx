# Feature Spec: Table support in md2docx

## Summary
Convert GitHub-flavored Markdown pipe tables into Word tables. The first row becomes a header row. Cells contain plain text only. This is one small task.

## Scope
- In: pipe tables with a header row, a delimiter row (`| --- | --- |`) and zero or more body rows.
- Out: inline formatting in cells (bold, links, code), column alignment (`:---:`), nested blocks in cells, escaped pipes unless trivial.

## Changes (follows "Adding a Block Kind" in AGENTS.md)
1. **`src/markdown.ts`**: add a `table` member to `Block`, e.g. `{ kind: 'table'; header: string[]; rows: string[][] }`. In `parseMarkdown`, detect a line starting with `|` followed by a delimiter row, then collect consecutive pipe lines as body rows. Trim cells and drop the outer pipes. Pad or trim short or long rows to the header width so the table is rectangular.
2. **`src/convert.ts`**: add a `table` case to `render`. Widen the return type to `Paragraph | Table` and widen the section `children` type to match. The header row is marked as a table header row, with bold text as the only header styling. Body cells are plain text runs.
3. **`test/convert.test.ts`**: add one tagged test, `[B:tables] converts a pipe table`. It converts a small table, unzips the result with `jszip`, and asserts on `word/document.xml`: a `<w:tbl>` exists, the header and a body cell text appear, and the expected number of rows exist. Search first for an existing test to extend; add no other tests.
4. **`samples/tables.md`**: a synthetic sample with a heading, a short paragraph and a 3-column table, so the canary renders it.

## Constraints from the gate
- Strict TypeScript with `noUncheckedIndexedAccess`; erasable syntax only; `.ts` import extensions and `import type` for types.
- No `any`, no lint disables, no file over 400 lines, no emails or tokens in samples or tests.
- Do not touch protected paths (`scripts/`, `specs/`, `canaveral/`, `tsconfig*.json`, `.github/`) or `package.json` scripts. No new dependencies; `jszip` is already a devDependency.

## Acceptance criteria
- `pnpm test` passes, including the new `[B:tables] converts a pipe table` test.
- `node src/cli.ts samples/tables.md /tmp/out.docx` produces a docx containing a Word table with a header row.
- Existing heading and paragraph output is unchanged.
- `pnpm canary` renders the new sample with `reports/failures.json` equal to `[]`.

## Open questions
See the questions list for reviewer decisions.

## Answers

1. Should Word tables get explicit single-line borders on all cells? Single-line borders on all cells
2. Should an empty paragraph follow each table so adjacent tables do not merge in Word? Add empty paragraph after each table
3. How should pipe tables inside blockquotes or list items be handled? Out of scope, leave current parser behavior unchanged
4. Should table column widths be equal shares of the full page width? Full page width, equal column widths

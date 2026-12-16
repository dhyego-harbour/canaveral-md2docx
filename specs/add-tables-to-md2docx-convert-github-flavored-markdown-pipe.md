# Feature Spec: GFM Pipe Tables in md2docx

## Summary
Convert GitHub-flavored Markdown pipe tables into native Word tables in the generated `.docx`. Scope is deliberately small: a header row plus body rows with plain-text cells.

## Goals
- Detect GFM pipe tables in the Markdown input (header row, delimiter row such as `| --- | --- |`, zero or more body rows).
- Emit a Word table (`w:tbl`) with one header row and one row per body line.
- Cell content is rendered as plain text.

## Non-goals
- Inline formatting inside cells (bold, italic, links, code).
- Column alignment from `:---:` markers.
- Merged cells, nested tables, multi-line cells.
- Custom column widths or theming beyond a basic table style.

## Behavior
1. A table starts at a line containing pipes followed immediately by a valid delimiter row. Otherwise the lines remain a paragraph.
2. The first row is the header. It is marked as a header row (repeats on page break) and rendered bold.
3. Leading and trailing pipes are optional. Cell text is trimmed. `\|` is an escaped pipe and becomes a literal `|`.
4. Rows with fewer cells than the header are padded with empty cells. Extra cells are dropped.
5. The table ends at the first blank line or non-table line.
6. Tables get single-line borders on all cells so they are visible in Word.

## Implementation Notes
- Add a table node to the existing parse step, and a table renderer to the docx-building step, following the current block-element pattern in the repo.
- Use the table primitives of the docx library already in use; add no new dependency.
- Keep parsing in a small pure function so it can be unit tested.

## Testing
- Unit tests for the parser: basic table, no outer pipes, escaped pipe, short and long rows, invalid delimiter row (stays a paragraph), table followed by a paragraph.
- One end-to-end test: convert a sample Markdown file and assert the output contains a table with the expected row and cell count.

## Acceptance Criteria
- A sample Markdown file with a 3-column, 3-row table opens in Word with a bold header row, bordered cells, and correct text.
- Existing tests still pass.

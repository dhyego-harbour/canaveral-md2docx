<h1 align="center">md2docx</h1>

<p align="center">
  <strong>Turn a Markdown file into a Word document.</strong><br>
  Headings and paragraphs today. The test project for Canaveral, our agent-swarm factory.
</p>

<p align="center">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white">
  <img alt="Node 22" src="https://img.shields.io/badge/node-22%20%C2%B7%20native%20TS-339933?logo=node.js&logoColor=white">
  <img alt="status" src="https://img.shields.io/badge/status-baseline-E67E22">
</p>

## Quickstart

```sh
asdf install          # Node 22.23.4 and pnpm 11.24.0 from .tool-versions
pnpm install
node src/cli.ts samples/nested-headings.md out.docx
pnpm test
```

## What It Does

| Markdown | Word |
|---|---|
| `#` to `######` | Heading 1 to Heading 6 |
| text between blank lines | a paragraph (source line breaks join into one) |

### Horizontal rules

A line holding only `---` becomes a horizontal line between the blocks around it. `***` and `___` work the same way.

```md
First paragraph.

---

Second paragraph.
```

- The rule is an empty paragraph with a full-width bottom border and minimal spacing. The style is fixed and not configurable.
- Rules also work inside list items (`- ---`) and blockquotes (`> ---`) with the same rendering.
- A leading `---` block is front matter, and skipped, only if everything up to the closing `---` parses as a YAML mapping; otherwise it is a rule.
- `---` directly under a text line is a setext H2 heading (CommonMark), not a rule.
- `---` inside a fenced code block or inline code stays literal text.

See `samples/horizontal-rules.md` for a full example.

## Contributing

See [AGENTS.md](AGENTS.md) for the layout and the rules the factory gate enforces.

## Checks

The merge gate is owned by the factory, not by this repo. Locally, run `pnpm test`. The canary (`pnpm canary`) runs after each merge: all tests, then it converts every file in `samples/` into `reports/docx/` and writes `reports/failures.json`.

# md2docx - Agent Guide

Read by Claude Code (through `CLAUDE.md`) and Codex (`AGENTS.md`). You are a Canaveral swarm builder: a sealed lane writes a change here, the factory gates it, two reviewers check it, and a script merges it.

## What This Is

md2docx is a small strict-TypeScript CLI: `md2docx <in.md> <out.docx>` turns Markdown into a Word `.docx` with the `docx` npm package. It handles headings (`#` to `######`) and paragraphs. The first feature the swarm will add is tables.

## Layout

```
src/markdown.ts        Markdown to a list of blocks (heading, paragraph); add new block kinds here
src/convert.ts         blocks to a DOCX Buffer; one case per block kind
src/cli.ts             the command line
test/*.test.ts         tests, one file per area
samples/*.md           small synthetic inputs the canary renders
scripts/               the canary's render step (protected, see below)
goldens/               Wordbox golden renders, added by the owner only
specs/                 specs land here through the factory (protected)
canaveral/             factory files (protected)
```

## Commands

```sh
pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile   # what the gate runs
node src/cli.ts samples/nested-headings.md /tmp/out.docx
pnpm test                    # node --test over every test file
pnpm canary                  # tests, then render every sample into reports/ (writes the repo; the gate never runs it)
```

There is no `gate` script. The factory runs the type check, the lint and the tests itself, with its own tools and config. Do not add a tool config to this repo: it is ignored.

## What the Factory Gate Checks

Know these before you write code. Each one fails the gate.

- **Types.** The gate runs the factory's `tsc` 7.0.2 as `tsc --noEmit -p tsconfig.json`. Keep `tsconfig.json` self-contained (no `extends`), strict, with no `allowJs` or `checkJs`.
- **TypeScript only, erasable syntax.** No `.js`, `.mjs` or `.cjs`, no `enum`, no `namespace`, no parameter properties. Import with the `.ts` extension and use `import type` for types. Node 22 strips the types to run files.
- **Lint (the factory's config, not ours).** No `any`, no ts-comment directives (`@ts-ignore`, `@ts-nocheck`; `@ts-expect-error` needs `#<issue>`), consistent type imports, no `debugger`. Lint disables (`eslint-disable`, `oxlint-disable`) are refused too.
- **Tests run one file at a time.** Each test file runs alone under `node --test`, with `/work` read-only and no network. A test may write only under `os.tmpdir()`. Test files are named `*.test.ts` (or another Node default name such as `test-*.ts` or anything under `test/`).
- **Every test file has at least one test.** No skipped, `only` or to-do tests. A gate that runs 0 tests fails. Never delete a test file.
- **Titles are tagged and unique.** See Test Discipline below.
- **Banned in non-test source files:** `process.exit` (set `process.exitCode`), importing `node:module` or `node:v8`, `process.on('exit')`, overriding `process.stdout.write` or `process.stderr.write`, and the text `NODE_TEST_CONTEXT`.
- **Limits.** No file over 400 lines. A marker for unfinished work (the usual to-do and fix-me words) must cite an issue number, such as `#42`. No emails, tokens or 12-digit ids in added lines (use synthetic values in samples and tests).
- **Dependencies.** Registry versions only: no `link:`, `file:`, `git:` or `workspace:`. Do not add or change `typescript`, `oxlint`, `vite-plus` or `eslint`: the factory owns them. Do not change `package.json` `scripts`, `pnpm`, `packageManager`, `overrides` or `resolutions`. Commit `pnpm-lock.yaml` with any dependency change.
- **Protected paths a lane may not change:** `.github/`, `specs/`, `scripts/`, `canaveral/`, `tsconfig*.json`, `.gitignore`, `.npmrc`, `.pnpmfile.*`, `pnpm-workspace.yaml` and the other config files the factory lists. If your change needs one, say so in the PR instead of editing it.

## The Canary

After each merge the factory runs `pnpm install --frozen-lockfile --ignore-scripts --ignore-pnpmfile && pnpm canary` on the new main tip, with the repo writable. `scripts/render-samples.ts` converts every `samples/*.md` into `reports/docx/<name>.docx` (the factory renders them in Wordbox) and writes `reports/failures.json`: `[]`, or entries `{ fingerprint, title, log }`. A new feature should come with a sample that exercises it.

## Adding a Block Kind

A table is the next one. Follow the same steps for any new construct.

1. Add a member to `Block` in `src/markdown.ts` and parse it in `parseMarkdown`.
2. Add a case to `render` in `src/convert.ts`. `render` returns `Paragraph` today and a table returns a `Table`, so widen its return type to `Paragraph | Table` and the `children` type of the section with it.
3. Test it in the existing `test/convert.test.ts` as a new tagged test, such as `[B:tables] converts a pipe table`. Unzip the result with `jszip` and assert on `word/document.xml`, the way the existing test does.
4. Add a sample under `samples/` so the canary renders it.

Keep `@types/node` and `jszip` as devDependencies: the factory `tsc` and the tests need them.

## Rules

- Keep the code obviously extensible: a new Markdown construct is a new `Block` member in `src/markdown.ts` plus one case in `src/convert.ts`.
- Strict TypeScript with `noUncheckedIndexedAccess`. Match the surrounding code: small functions, early returns, comments only for the why.
- English everywhere: code, docs, commits.
- Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`), ending with the attribution lines the agent harness asks for.

### Test Discipline

- **A test protects a rule or a behavior a person would notice.** Each test title names what it protects, such as `[R36] refuses merge when head moved`.
- **Search before you add.** If a test already covers the behavior, extend it or leave it alone. Never add a second one.
- **No tests for what the compiler, a library or the framework already guarantees.** That covers types, getters, Zod parsing, React rendering and formatting snapshots.
- **One test per way to break a rule, not one per function.**
- **Integration tests prove the wiring once.** Logic is proven in unit tests, not again through Docker or the network.
- **The factory checks this in the gate.** Its `check-tests` and its test reporter fail the gate when a test title has no tag, two tests share a title, a test has no assertion, or a file reports fewer tests than it declares. They live in the factory, not in this repo, and you cannot run them locally. `pnpm test` only runs the tests.
- **The reviewers refuse** changes that add duplicate, useless or tag-less tests. This is part of their rubric, in `canaveral-md2docx` too.

Tags are `[R<n>]` (a safety rule), `[ADR-<nnnn>]` (a decision) or `[B:<behavior>]` (a behavior a person would notice). In this repo use `[B:<behavior>]`.

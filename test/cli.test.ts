import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);

test('[B:cli] writes a docx file to the given path', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'md2docx-'));
  const input = join(dir, 'in.md');
  const output = join(dir, 'out.docx');
  await writeFile(input, '# Title\n\nBody text.\n');
  await run('node', [join(import.meta.dirname, '../src/cli.ts'), input, output]);
  const bytes = await readFile(output);
  assert.equal(bytes.subarray(0, 2).toString('latin1'), 'PK');
});

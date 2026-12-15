import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { convert } from '../src/convert.ts';

// The canary's render step. It converts every sample to reports/docx/<name>.docx, which the factory
// renders in the Wordbox fleet, and writes reports/failures.json: [] or { fingerprint, title, log } entries.
// It runs in the build stage, where the repo is writable. The tests run before it and never write here.
type Failure = { fingerprint: string; title: string; log: string };

const root = join(import.meta.dirname, '..');
const samples = join(root, 'samples');
const reports = join(root, 'reports');
const failures: Failure[] = [];

await mkdir(join(reports, 'docx'), { recursive: true });
for (const file of (await readdir(samples)).filter((f) => f.endsWith('.md')).sort()) {
  const name = basename(file, '.md');
  try {
    await writeFile(join(reports, 'docx', `${name}.docx`), await convert(await readFile(join(samples, file), 'utf8')));
  } catch (error) {
    const log = error instanceof Error ? (error.stack ?? error.message) : String(error);
    failures.push({ fingerprint: `convert-${createHash('sha256').update(`${name}:${log.split('\n')[0]}`).digest('hex').slice(0, 12)}`, title: `sample ${name} failed to convert`, log });
  }
}
await writeFile(join(reports, 'failures.json'), `${JSON.stringify(failures, null, 2)}\n`);
if (failures.length > 0) process.exitCode = 1;

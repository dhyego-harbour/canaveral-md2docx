import { readFile, writeFile } from 'node:fs/promises';
import { convert } from './convert.ts';

async function main(args: string[]): Promise<void> {
  const [input, output] = args;
  if (input === undefined || output === undefined || args.length !== 2) {
    console.error('usage: md2docx <in.md> <out.docx>');
    process.exitCode = 1;
    return;
  }
  try {
    await writeFile(output, await convert(await readFile(input, 'utf8')));
  } catch (error) {
    console.error(`md2docx: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

await main(process.argv.slice(2));

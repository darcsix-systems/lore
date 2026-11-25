// `lore import-wavedrom <file.json>`: reads a WaveDrom diagram and prints the `timing` block that says the same.
// It only prints: send the text where you want it (`> block.md`). Nothing is written by the tool.
import { readFile } from 'node:fs/promises';
import { convertWaveDrom } from '../shared/timing/wavedrom.ts';

const USAGE = `usage: lore import-wavedrom <file.json|-> [--as markdown|asciidoc|yaml]
Prints a timing block for the WaveDrom diagram in the file ("-" reads standard input), and says on standard error what it could not carry across.`;

class UsageError extends Error {}

async function main(argv: string[]) {
  let input: string | undefined, as = 'markdown';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--as') { as = argv[++i] ?? ''; if (!['markdown', 'asciidoc', 'yaml'].includes(as)) throw new UsageError('--as must be markdown, asciidoc or yaml'); }
    else if (a === '-h' || a === '--help') { console.log(USAGE); return; }
    else if (a.startsWith('-') && a !== '-') throw new UsageError(`unknown option ${a}`);
    else if (input === undefined) input = a;
    else throw new UsageError('only one file can be converted at a time');
  }
  if (!input) throw new UsageError(USAGE);
  const text = input === '-'
    ? await new Promise<string>((resolve, reject) => { const chunks: Buffer[] = []; process.stdin.on('data', (c: Buffer | string) => chunks.push(Buffer.from(c))).on('end', () => resolve(Buffer.concat(chunks).toString('utf8'))).on('error', reject); })
    : await readFile(input, 'utf8').catch(() => { throw new UsageError(`${input} was not found`); });
  if (text.length > 1_000_000) throw new UsageError('That file is too large for a WaveDrom diagram');
  const { yaml, warnings } = convertWaveDrom(text);
  for (const w of warnings) console.error(`warning: ${w}`);
  process.stdout.write(as === 'yaml' ? yaml : as === 'asciidoc' ? `[source,timing]\n----\n${yaml}----\n` : `\`\`\`timing\n${yaml}\`\`\`\n`);
}

main(process.argv.slice(2)).catch(e => {
  console.error(`error: ${e instanceof Error ? e.message : e}`);
  process.exit(e instanceof UsageError ? 2 : 1);
});

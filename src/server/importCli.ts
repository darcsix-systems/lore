// `lore import-wavedrom <file.json>`: reads a WaveDrom diagram and prints the `timing` block that says the same (a `logic` block for a
// WaveDrom logic diagram, the `assign` kind).
// `lore import-bitfield <file.json>`: the same for a WaveDrom register diagram, as a `register` block.
// It only prints: send the text where you want it (`> block.md`). Nothing is written by the tool.
import { readFile } from 'node:fs/promises';
import { convertWaveDrom } from '../shared/timing/wavedrom.ts';
import { convertBitfield } from '../shared/register/bitfield.ts';

const KINDS = {
  wavedrom: { block: 'timing', what: 'timing block for the WaveDrom diagram (a logic block for a WaveDrom logic diagram)', convert: convertWaveDrom },
  bitfield: { block: 'register', what: 'register block for the WaveDrom register diagram (bitfield)', convert: convertBitfield },
} as const;
type Kind = keyof typeof KINDS;

const usage = (kind: Kind) => `usage: lore import-${kind} <file.json|-> [--as markdown|asciidoc|yaml]
Prints a ${KINDS[kind].what} in the file ("-" reads standard input), and says on standard error what it could not carry across.`;

class UsageError extends Error {}

async function main(kind: Kind, argv: string[]) {
  const USAGE = usage(kind);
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
  const result = KINDS[kind].convert(text);
  const { yaml, warnings } = result;
  for (const w of warnings) console.error(`warning: ${w}`);
  const block = (result.block as string | undefined) ?? KINDS[kind].block;
  process.stdout.write(as === 'yaml' ? yaml : as === 'asciidoc' ? `[source,${block}]\n----\n${yaml}----\n` : `\`\`\`${block}\n${yaml}\`\`\`\n`);
}

const kind = process.argv[2] as Kind;
if (!(kind in KINDS)) { console.error('error: this is run as lore import-wavedrom or lore import-bitfield'); process.exit(2); }
main(kind, process.argv.slice(3)).catch(e => {
  console.error(`error: ${e instanceof Error ? e.message : e}`);
  process.exit(e instanceof UsageError ? 2 : 1);
});

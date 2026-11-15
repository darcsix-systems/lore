// `docs export <file> [-o out.pdf] [--strict]`: the same exporter the app's PDF button uses.
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PdfError } from './pdf/errors.ts';
import { exportDocument } from './pdf/export.ts';
import { loadPdfTeam } from './pdf/team.ts';
import { RepoRegistry } from './repos.ts';

const USAGE = 'usage: docs export <file> [-o out.pdf] [--strict]';

async function main(argv: string[]) {
  let input: string | undefined, output: string | undefined, strict = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--strict') strict = true;
    else if (a === '-o' || a === '--output') { output = argv[++i]; if (!output) throw new PdfError('-o needs a file name', 400); }
    else if (a.startsWith('-')) throw new PdfError(`unknown option ${a}`, 400);
    else if (input === undefined) input = a;
    else throw new PdfError('only one file can be exported at a time', 400);
  }
  if (!input) throw new PdfError(USAGE, 400);

  const file = await realpath(path.resolve(input)).catch(() => { throw new PdfError(`${input} was not found`, 404); });
  // The repo is the git repository the file is in, found the same way the viewer finds it.
  const registry = new RepoRegistry({ current: path.dirname(file) });
  await registry.refresh();
  const repo = registry.repos[0];
  if (!repo) throw new PdfError(`${input} is not in a folder that can be opened`, 400);
  const rel = path.relative(repo.root, file).split(path.sep).join('/');
  const team = await loadPdfTeam(process.env.DOCS_TOOL_TEAM_FILE ?? fileURLToPath(new URL('../../config/team.yaml', import.meta.url)));

  const result = await exportDocument({ name: repo.name, root: repo.root, hasId: repo.hasId }, rel, { team, strict });
  // The PDF goes where the person says, and by default into the folder they ran the command from, never next to the source.
  const target = path.resolve(output ?? result.filename);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, result.bytes);
  for (const w of result.warnings) console.error(`warning: ${w}`);
  if (target.startsWith(repo.root + path.sep)) console.error(`warning: ${target} is inside the repository, where it will show up as an untracked file.`);
  console.log(`${target} (${result.prov.status})`);
}

main(process.argv.slice(2)).catch(e => {
  console.error(`error: ${e instanceof Error ? e.message : e}`);
  process.exit(e instanceof PdfError && e.status === 400 ? 2 : 1);
});

// `lore export <file> [-o out.pdf] [--strict]`: the same exporter the app's PDF button uses.
// `lore export <file> --timeline <id|n> [-o out.html|out.svg|out.png]`: one timeline diagram as a standalone file.
// `lore export <file> --timing <id|n> [-o out.html|out.svg|out.png]`: the same for a timing diagram, and `--register` and `--memory` for the others.
import { mkdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PdfError } from './pdf/errors.ts';
import { exportDocument } from './pdf/export.ts';
import { loadPdfTeam } from './pdf/team.ts';
import { RepoRegistry } from './repos.ts';
import { ExportError, chooseTimelineFormat, exportTimeline, listTimelines } from './timelines.ts';
import type { DiagramKind } from './timelines.ts';
import { KIND_NAMES, diagramOf } from './render/diagrams.ts';

/** `--list-timelines`, `--list-registers`, `--list-memories`: the plural is the kind with an s, or ies after a y. */
const listFlag = (k: DiagramKind) => `--list-${k.replace(/y$/, 'ie')}s`;
import type { Scheme } from './render/timeline/standalone.ts';

const USAGE = `usage: lore export <file> [-o out.pdf] [--strict]
       lore export <file> --timeline <id|number> [--format html|svg|png] [--scheme auto|light|dark] [--scale 1-4] [-o out.html|out.svg|out.png]
       lore export <file> --timing <id|number> [--format html|svg|png] [--scheme auto|light|dark] [--scale 1-4] [-o out.html|out.svg|out.png]
       lore export <file> --register <id|number> [--format html|svg|png] [--scheme auto|light|dark] [--scale 1-4] [-o out.html|out.svg|out.png]
       lore export <file> --memory <id|number> [--format html|svg|png] [--scheme auto|light|dark] [--scale 1-4] [-o out.html|out.svg|out.png]
       lore export <file> --list-timelines
       lore export <file> --list-timings
       lore export <file> --list-registers
       lore export <file> --list-memories`;

async function main(argv: string[]) {
  let input: string | undefined, output: string | undefined, strict = false;
  // Which kind of diagram is asked for, and which one: `--timeline 2`, `--list-registers`, and so on.
  const pick: Partial<Record<DiagramKind, string>> = {};
  const lists = new Set<DiagramKind>();
  let format: string | undefined, scheme: string | undefined, scale: number | undefined;
  const value = (flag: string, i: number) => { const v = argv[i]; if (!v) throw new PdfError(`${flag} needs a value`, 400); return v; };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--strict') strict = true;
    else if (KIND_NAMES.some(k => a === `--${k}`)) pick[a.slice(2) as DiagramKind] = value(a, ++i);
    else if (KIND_NAMES.some(k => a === listFlag(k))) lists.add(KIND_NAMES.find(k => a === listFlag(k))!);
    else if (a === '--format') format = value(a, ++i);
    else if (a === '--scheme') scheme = value(a, ++i);
    else if (a === '--scale') { scale = Number(value(a, ++i)); if (!Number.isInteger(scale) || scale < 1 || scale > 4) throw new PdfError('--scale must be a whole number from 1 to 4', 400); }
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

  const asked = new Set<DiagramKind>([...Object.keys(pick) as DiagramKind[], ...lists]);
  if (asked.size) {
    if (strict) throw new PdfError('--strict is for PDFs', 400);
    if (asked.size > 1) throw new PdfError('Ask for one kind of diagram at a time: timelines, timing diagrams register diagrams or memory maps', 400);
    const diagram = [...asked][0]!;
    if (lists.has(diagram)) {
      const { timelines } = await listTimelines(repo.root, rel, repo.name, diagram);
      if (!timelines.length) console.log(`no ${diagramOf(diagram).nouns.toLowerCase()}`);
      for (const t of timelines) console.log(`${t.number}\t${t.id || '-'}\t${t.title || '-'}${t.error ? `\t(mistake: ${t.error})` : ''}`);
      return;
    }
    const fmt = chooseTimelineFormat(output, format, diagram);
    if (scheme !== undefined && scheme !== 'auto' && scheme !== 'light' && scheme !== 'dark') throw new PdfError('--scheme must be auto, light or dark', 400);
    const out = await exportTimeline(repo.root, rel, pick[diagram], fmt, (scheme ?? 'auto') as Scheme, repo.name, undefined, diagram, scale ?? 2);
    const target = path.resolve(output ?? out.filename);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, out.bytes ?? out.text);
    if (target.startsWith(repo.root + path.sep)) console.error(`warning: ${target} is inside the repository, where it will show up as an untracked file.`);
    console.log(target);
    return;
  }
  if (format !== undefined || scheme !== undefined || scale !== undefined) throw new PdfError('--format, --scheme and --scale are for diagrams (with --timeline, --timing, --register or --memory)', 400);

  const team = await loadPdfTeam(process.env.LORE_TEAM_FILE ?? fileURLToPath(new URL('../../config/team.yaml', import.meta.url)));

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
  process.exit((e instanceof PdfError || e instanceof ExportError) && e.status === 400 ? 2 : 1);
});

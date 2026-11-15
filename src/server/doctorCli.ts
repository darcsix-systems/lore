// Run by `lore doctor` after its install checks: reports problems with the repos that are open.
import { findGitRoot } from './git.ts';
import { repoFindings } from './doctor.ts';
import { openRegistry } from './repoSetup.ts';

// Like the viewer: the folder lore is run in counts only if it is in a git repo.
const here = process.cwd();
const registry = await openRegistry({ current: (await findGitRoot(here)) ? here : undefined });
const mark = { ok: 'ok  ', warn: 'warn', info: 'note' } as const;
for (const f of repoFindings(registry)) console.log(`${mark[f.level]} ${f.text}`);

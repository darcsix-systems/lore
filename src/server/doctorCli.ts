// Run by `lore doctor` after its install checks: reports problems with the repos that are open.
import { findGitRoot } from './git.ts';
import { repoFindings } from './doctor.ts';
import { openRegistry } from './repoSetup.ts';
import { loadPdfTeam } from './pdf/team.ts';
import { fileURLToPath } from 'node:url';

// Like the viewer: the folder lore is run in counts only if it is in a git repo.
const here = process.cwd();
const registry = await openRegistry({ current: (await findGitRoot(here)) ? here : undefined });
const mark = { ok: 'ok  ', warn: 'warn', info: 'note' } as const;
// The company details on the PDF cover: say whether the logo loads, since a bad one only shows up when a PDF is made.
const team = await loadPdfTeam(process.env.LORE_TEAM_FILE ?? fileURLToPath(new URL('../../config/team.yaml', import.meta.url)));
if (team.logo) console.log(`ok   PDF cover logo loaded (on the ${team.logo.position})${team.organisation ? `, organisation ${team.organisation}` : ''}`);
else if (team.organisation) console.log(`note PDF cover shows the organisation ${team.organisation} and no logo`);
for (const p of team.problems) console.log(`warn ${p}`);
for (const f of repoFindings(registry)) console.log(`${mark[f.level]} ${f.text}`);

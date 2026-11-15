// `docs check [dir] [--repo <dir>]... [--json] [--strict]`: broken links, includes, images and anchors.
// Exit status: 0 clean, 1 problems found, 2 bad usage.
import { fileURLToPath } from 'node:url';
import { checkRepos, type CheckResult } from './check.ts';
import { findGitRoot } from './git.ts';
import { RepoRegistry } from './repos.ts';
import { loadTeamRepos } from './team.ts';
import { UserConfigStore, userConfigDir } from './userconfig.ts';

const USAGE = 'usage: docs check [dir] [--repo <dir>]... [--json] [--strict]';
class UsageError extends Error {}

export function format(results: CheckResult[], strict: boolean): { text: string; failed: boolean } {
  const lines: string[] = [];
  let errors = 0, warnings = 0, documents = 0;
  for (const r of results) {
    documents += r.documents;
    lines.push(`${r.name}: ${r.documents} document${r.documents === 1 ? '' : 's'}`);
    for (const i of r.issues) {
      if (i.severity === 'error') errors++; else warnings++;
      lines.push(`  ${i.path}${i.line ? `:${i.line}` : ''}  ${i.severity}  ${i.message}`);
    }
    if (r.issues.length === 0) lines.push('  no problems');
  }
  const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;
  lines.push('', `${plural(errors, 'error')}, ${plural(warnings, 'warning')} in ${plural(documents, 'document')}`);
  return { text: lines.join('\n'), failed: errors > 0 || (strict && warnings > 0) };
}

async function main(argv: string[]) {
  let dir: string | undefined, json = false, strict = false;
  const session: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--json') json = true;
    else if (a === '--strict') strict = true;
    else if (a === '--repo') { const v = argv[++i]; if (!v) throw new UsageError('--repo needs a directory'); session.push(v); }
    else if (a === '-h' || a === '--help') { console.log(USAGE); return 0; }
    else if (a.startsWith('-')) throw new UsageError(`unknown option ${a}`);
    else if (dir === undefined) dir = a;
    else throw new UsageError(`only one directory can be given; use --repo for more (${a})`);
  }
  const current = dir ?? process.cwd();
  if (dir === undefined && session.length === 0 && !(await findGitRoot(current))) throw new UsageError(`${current} is not in a git repository. Run docs check inside one, or give a directory.`);

  // Every repo the viewer would open can be the target of a repo:// link; only the ones named here are checked.
  const store = new UserConfigStore(userConfigDir());
  const team = await loadTeamRepos(process.env.DOCS_TOOL_TEAM_FILE ?? fileURLToPath(new URL('../../config/team.yaml', import.meta.url)));
  const registry = new RepoRegistry({
    current, session, team: team.repos,
    settings: async () => { const c = await store.read(); return { repos: c.repos ?? [], workspace: c.workspace ?? null }; },
  });
  await registry.refresh();
  const targets = registry.repos.filter(r => r.tier === 'current' || r.tier === 'session');
  if (targets.length === 0) throw new UsageError(`${current} could not be opened`);
  const lookup = { find: (id: string) => registry.find(id), missing: (id: string) => registry.notCloned.find(m => m.id === id)?.command };

  const results = await checkRepos(targets, lookup);
  const out = format(results, strict);
  if (json) console.log(JSON.stringify({ ok: !out.failed, repos: results }, null, 2)); else console.log(out.text);
  return out.failed ? 1 : 0;
}

main(process.argv.slice(2)).then(code => { process.exitCode = code; }, e => {
  console.error(`error: ${e instanceof Error ? e.message : e}`);
  if (e instanceof UsageError) console.error(USAGE);
  process.exitCode = e instanceof UsageError ? 2 : 1;
});

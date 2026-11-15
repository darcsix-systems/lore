// What `lore doctor` says about the repos that are open. Install checks (Node, Git, the PDF engine) live in bin/lore.mjs.
import type { RepoRegistry } from './repos.ts';

export interface Finding { level: 'ok' | 'warn' | 'info'; text: string }

export function repoFindings(registry: RepoRegistry): Finding[] {
  const out: Finding[] = [];
  const repos = registry.repos;
  out.push({ level: 'ok', text: `${repos.length} ${repos.length === 1 ? 'repository' : 'repositories'} open${repos.length ? `: ${repos.map(r => r.id).join(', ')}` : ''}` });
  for (const r of repos) {
    if (!r.hasId) out.push({ level: 'warn', text: `${r.name} has no .lore.yaml id, so its folder name is used in cross-repo links and PDF audit lines. Add \`id: ${r.id}\` to .lore.yaml in ${r.root} so they stay valid if the folder is renamed.` });
    if (!r.isGit) out.push({ level: 'warn', text: `${r.name} is not a git repository, so PDFs made from it cannot be traced to a commit.` });
  }
  for (const m of registry.notCloned) out.push({ level: 'info', text: `${m.id} is on the team list but not cloned here. To read it: ${m.command}` });
  for (const p of registry.problems) out.push({ level: 'warn', text: p });
  return out;
}

// Opens the repos the way the viewer would, for the command-line tools (`lore check`, `lore doctor`).
import { fileURLToPath } from 'node:url';
import { RepoRegistry } from './repos.ts';
import { loadTeamRepos } from './team.ts';
import { UserConfigStore, userConfigDir } from './userconfig.ts';

/** The current folder and `--repo` folders, plus the person's saved repos, workspace and the team list. */
export async function openRegistry(opts: { current?: string; session?: string[] }) {
  const store = new UserConfigStore(userConfigDir());
  const team = await loadTeamRepos(process.env.LORE_TEAM_FILE ?? fileURLToPath(new URL('../../config/team.yaml', import.meta.url)));
  const registry = new RepoRegistry({
    current: opts.current, session: opts.session ?? [], team: team.repos, teamProblems: team.problems,
    settings: async () => { const c = await store.read(); return { repos: c.repos ?? [], workspace: c.workspace ?? null }; },
  });
  await registry.refresh();
  return registry;
}

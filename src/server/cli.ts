import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { serve } from '@hono/node-server';
import { USAGE, parseArgs } from './args.ts';
import { createApp } from './app.ts';
import { findGitRoot } from './git.ts';
import { RepoRegistry } from './repos.ts';
import { loadPdfTeam } from './pdf/team.ts';
import { loadTeamRepos } from './team.ts';
import { UserConfigStore, userConfigDir } from './userconfig.ts';
import { createThemeService } from './themeSetup.ts';

function openBrowser(url: string) {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : ['xdg-open', [url]];
  const child = spawn(cmd!, args as string[], { stdio: 'ignore', detached: true });
  child.on('error', () => console.log('Could not open a browser. Open the link above yourself.'));
  child.unref();
}

export async function main(argv: string[]) {
  const args = parseArgs(argv);
  const { port, open, theme } = args;
  const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
  const store = new UserConfigStore(userConfigDir());
  const teamFile = process.env.DOCS_TOOL_TEAM_FILE ?? here('../../config/team.yaml');
  const team = await loadTeamRepos(teamFile);
  const pdfTeam = await loadPdfTeam(teamFile);
  const settings = async () => { const c = await store.read(); return { repos: c.repos ?? [], workspace: c.workspace ?? null }; };
  // Run bare from a folder that is not a repo (a home folder, say), and the person's own repos are what they want to see.
  let current = args.current ?? process.cwd();
  if (args.current === undefined && !(await findGitRoot(current))) {
    const s = await settings();
    if (s.repos.length || s.workspace || args.session.length) current = '';
  }
  const registry = new RepoRegistry({ current: current || undefined, session: args.session, settings, team: team.repos, teamProblems: [...team.problems, ...pdfTeam.problems] });
  await registry.refresh();
  if (registry.repos.length === 0) throw new Error('no repositories found. Run docs inside a docs repo, or give a directory.');
  let listening = port;
  // `npm run dev` fixes the login link and session so a restart doesn't sign the browser out. Both must be long and given together.
  const devToken = process.env.DOCS_DEV_TOKEN, devSession = process.env.DOCS_DEV_SESSION;
  const dev = devToken && devSession && devToken.length >= 32 && devSession.length >= 32 ? { token: devToken, session: devSession } : {};
  const { app, token } = createApp({
    ...dev,
    registry, store, pdf: pdfTeam, themes: await createThemeService({ session: theme, store }), clientDir: new URL('../client/', import.meta.url), port: () => listening,
  });
  // Hono's lightweight global Response breaks libraries that use the real one (Shiki's WASM loader).
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port, overrideGlobalObjects: false }, info => {
    listening = (info as AddressInfo).port;
    const url = `http://127.0.0.1:${listening}/?t=${token}`;
    for (const r of registry.repos) console.log(`${r.id}: ${r.root}${r.isGit ? '' : '  (not a git repository)'}`);
    for (const m of registry.notCloned) console.log(`${m.id}: not cloned. ${m.command}`);
    for (const p of registry.problems) console.log(`note: ${p}`);
    console.log(`\nDocs are available at:\n  ${url}\n\nThis link works once, for the first browser that opens it. Press Ctrl+C to stop.`);
    if (open) openBrowser(url);
  });
  const stop = () => { server.close(); process.exit(0); };
  process.on('SIGINT', stop); process.on('SIGTERM', stop);
}

main(process.argv.slice(2)).catch(e => { console.error(`error: ${e.message}\n${USAGE}`); process.exit(1); });

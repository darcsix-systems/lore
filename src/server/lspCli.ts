// `lore lsp`: the language server for editors (PLAN.md section 11). Standard output carries the protocol and nothing else.
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { serve as serveHttp, type ServerType } from '@hono/node-server';
import { createApp } from './app.ts';
import { FollowHub } from './follow.ts';
import { LanguageServer, serve } from './lsp/server.ts';
import { RepoRegistry } from './repos.ts';
import { loadPdfTeam } from './pdf/team.ts';
import { loadTeamRepos } from './team.ts';
import { UserConfigStore, userConfigDir } from './userconfig.ts';
import { createThemeService } from './themeSetup.ts';

const log = (message: string) => { process.stderr.write(`lore lsp: ${message}\n`); };

export async function main(argv: string[]) {
  if (argv.length) {
    log(argv.includes('-h') || argv.includes('--help') ? 'usage: lore lsp (started by an editor; speaks the Language Server Protocol on stdio)' : `unknown arguments: ${argv.join(' ')}`);
    process.exit(argv.includes('-h') || argv.includes('--help') ? 0 : 2);
  }
  // Anything that prints would corrupt the protocol, so stray output goes to standard error.
  console.log = (...a: unknown[]) => { console.error(...a); };
  console.info = console.log;

  const here = (rel: string) => fileURLToPath(new URL(rel, import.meta.url));
  const { version } = JSON.parse(await readFile(here('../../package.json'), 'utf8')) as { version: string };
  const store = new UserConfigStore(userConfigDir());
  const teamFile = process.env.LORE_TEAM_FILE ?? here('../../config/team.yaml');
  const team = await loadTeamRepos(teamFile);
  const pdfTeam = await loadPdfTeam(teamFile);
  const settings = async () => { const c = await store.read(); return { repos: c.repos ?? [], workspace: c.workspace ?? null }; };
  // No current repo: each document brings its own (its git repo, or its folder), and the person's saved repos make repo:// links work.
  const registry = new RepoRegistry({ settings, team: team.repos, teamProblems: [...team.problems, ...pdfTeam.problems] });
  await registry.refresh();
  for (const p of registry.problems) log(`note: ${p}`);

  const hub = new FollowHub();
  interface Http { server: ServerType; newLink: ReturnType<typeof createApp>['newLink']; port: number }
  const running: { http?: Http } = {};
  let starting: Promise<Http> | null = null;
  // The preview server starts the first time the editor asks for a preview, and not before.
  const startHttp = () => starting ??= (async () => {
    let listening = 0;
    const { app, newLink } = createApp({
      registry, store, pdf: pdfTeam, follow: hub, themes: await createThemeService({ store }),
      clientDir: new URL('../client/', import.meta.url), port: () => listening,
    });
    return new Promise<Http>((resolve, reject) => {
      // Hono's lightweight global Response breaks libraries that use the real one (Shiki's WASM loader).
      const server = serveHttp({ fetch: app.fetch, hostname: '127.0.0.1', port: 0, overrideGlobalObjects: false }, info => {
        listening = (info as AddressInfo).port;
        running.http = { server, newLink, port: listening };
        resolve(running.http);
      });
      server.on('error', reject);
    });
  })();

  const server = new LanguageServer({
    registry, hub, version, log,
    openPreview: async () => {
      const h = await startHttp();
      return `http://127.0.0.1:${h.port}/?t=${h.newLink('/follow')}`;
    },
  });
  const code = await serve(process.stdin, process.stdout, server, log);
  hub.end();
  // Give the follow page a moment to hear that the editor has gone, then stop.
  if (running.http) { await new Promise(r => setTimeout(r, 200)); running.http.server.close(); }
  process.exit(code);
}

main(process.argv.slice(2)).catch(e => { log(`error: ${(e as Error).message}`); process.exit(1); });

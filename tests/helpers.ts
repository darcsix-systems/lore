import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scratchDir } from './tmp.ts';
import { createApp } from '../src/server/app.ts';
import { RepoRegistry } from '../src/server/repos.ts';
import { UserConfigStore } from '../src/server/userconfig.ts';
import { createThemeService } from '../src/server/themeSetup.ts';
import type { FollowHub } from '../src/server/follow.ts';

export const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd, stdio: 'pipe', encoding: 'utf8' });

export interface Fixture { dir: string; repo: string; outside: string; cleanup: () => void }

/** A git repo plus a sibling directory holding a secret that must never be served. */
export function makeFixture(files: Record<string, string> = {}): Fixture {
  const dir = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'lore-')));
  const repo = path.join(dir, 'repo');
  const outside = path.join(dir, 'outside');
  mkdirSync(path.join(repo, 'docs'), { recursive: true });
  mkdirSync(outside);
  writeFileSync(path.join(outside, 'secret.txt'), 'TOP-SECRET-OUTSIDE');
  writeFileSync(path.join(outside, 'secret.png'), 'TOP-SECRET-OUTSIDE');
  writeFileSync(path.join(outside, 'secret.md'), '# TOP-SECRET-OUTSIDE');
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(repo, rel)), { recursive: true });
    writeFileSync(path.join(repo, rel), text);
  }
  git(repo, 'init', '-q', '-b', 'main');
  return { dir, repo, outside, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export const link = (target: string, at: string) => symlinkSync(target, at);
export const commitAll = (repo: string) => { git(repo, 'add', '-A'); git(repo, 'commit', '-q', '-m', 'x'); };

export const PORT = 4321;
export const HOST = `127.0.0.1:${PORT}`;

export interface AppOptions {
  /** Folders opened as temporary (--repo) repos. */
  extra?: string[];
  theme?: Parameters<typeof createThemeService>[0];
  team?: Array<{ id: string; url: string }>;
  /** The person's settings file contents, written before the app starts. */
  user?: { repos?: string[]; workspace?: string };
  configDir?: string;
  /** Turns on the follow routes, as `lore lsp` does. */
  follow?: FollowHub;
}

export async function makeApp(repoDir: string, extraOrOpts: string[] | AppOptions = [], themeOpts: Parameters<typeof createThemeService>[0] = {}) {
  const o: AppOptions = Array.isArray(extraOrOpts) ? { extra: extraOrOpts, theme: themeOpts } : extraOrOpts;
  const configDir = o.configDir ?? scratchDir('lore-cfg-');
  const store = new UserConfigStore(configDir);
  if (o.user) await store.write(o.user);
  const registry = new RepoRegistry({
    current: repoDir, session: o.extra ?? [], team: o.team ?? [],
    settings: async () => { const c = await store.read(); return { repos: c.repos ?? [], workspace: c.workspace ?? null }; },
  });
  await registry.refresh();
  const repos = registry.repos;
  const { app, token, session, newLink } = createApp({ follow: o.follow, registry, store, themes: await createThemeService({ store, ...o.theme }), clientDir: new URL('../dist/client/', import.meta.url), port: () => PORT, token: 'test-login-token', session: 'test-session-secret' });
  const headers = (more: Record<string, string> = {}) => ({ Host: HOST, Cookie: `lore_session=${session}`, ...more });
  const get = (url: string, more: Record<string, string> = {}) => app.request(`http://${HOST}${url}`, { headers: headers(more) });
  const send = (method: string, url: string, body?: unknown, more: Record<string, string> = {}) =>
    app.request(`http://${HOST}${url}`, { method, headers: headers({ Origin: `http://${HOST}`, 'Content-Type': 'application/json', ...more }), body: body === undefined ? undefined : JSON.stringify(body) });
  return { app, token, session, newLink, registry, repos, headers, get, send, store, configDir };
}

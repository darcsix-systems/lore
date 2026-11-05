import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../src/server/app.ts';
import { openRepos } from '../src/server/repos.ts';
import { createThemeService } from '../src/server/themeSetup.ts';

export const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd, stdio: 'pipe', encoding: 'utf8' });

export interface Fixture { dir: string; repo: string; outside: string; cleanup: () => void }

/** A git repo plus a sibling directory holding a secret that must never be served. */
export function makeFixture(files: Record<string, string> = {}): Fixture {
  const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'docs-tool-')));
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

export async function makeApp(repoDir: string, extra: string[] = [], themeOpts: Parameters<typeof createThemeService>[0] = {}) {
  const repos = await openRepos([repoDir, ...extra]);
  const { app, token, session } = createApp({ repos, themes: await createThemeService({ configDir: mkdtempSync(path.join(tmpdir(), 'docs-tool-cfg-')), ...themeOpts }), clientDir: new URL('../dist/client/', import.meta.url), port: () => PORT, token: 'test-login-token', session: 'test-session-secret' });
  const headers = (more: Record<string, string> = {}) => ({ Host: HOST, Cookie: `docs_session=${session}`, ...more });
  const get = (url: string, more: Record<string, string> = {}) => app.request(`http://${HOST}${url}`, { headers: headers(more) });
  return { app, token, session, repos, headers, get };
}

import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, writeFileSync, mkdirSync, mkdtempSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ALLOWED, findGitRoot, gitState, runGit } from '../src/server/git.ts';
import { commitAll, git, makeFixture, type Fixture } from './helpers.ts';

let fx: Fixture | undefined;
afterEach(() => { fx?.cleanup(); fx = undefined; });

describe('read-only git', () => {
  it('lists exactly the commands PLAN.md permits', () => {
    expect([...ALLOWED].sort()).toEqual(['rev-parse', 'status', 'symbolic-ref', 'tag']);
  });
  it('refuses any other subcommand at runtime', async () => {
    fx = makeFixture({ 'a.md': '# a' });
    for (const sub of ['commit', 'add', 'checkout', 'fetch', 'push', 'config', 'reset', 'clean', 'log']) {
      await expect(runGit(fx.repo, sub as never, [])).rejects.toThrow(/not permitted/);
    }
  });
  it('only src/server/git.ts runs git, and only with allowed subcommands', () => {
    const dir = path.resolve(import.meta.dirname, '../src');
    const files: string[] = [];
    const walk = (d: string) => { for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(e.name)) files.push(p); } };
    walk(dir);
    const gitFile = path.join('server', 'git.ts');
    const launcher = path.join('server', 'cli.ts');       // starts the browser, nothing else
    for (const f of files) {
      const text = readFileSync(f, 'utf8');
      const spawns = /child_process/.test(text);
      if (f.endsWith(gitFile)) expect(spawns).toBe(true);
      else if (f.endsWith(launcher)) {
        expect(text, f).not.toMatch(/['"]git['"]/);
        expect(text, f).not.toMatch(/\bexec(File)?(Sync)?\(/);
      } else expect(spawns, `${f} must not start processes`).toBe(false);
      for (const m of text.matchAll(/runGit\(\s*[^,]+,\s*'([^']+)'/g)) expect(ALLOWED as readonly string[], `${f}: ${m[1]}`).toContain(m[1]);
    }
  });
  it('does not run hooks or fsmonitor programs from the repo', async () => {
    fx = makeFixture({ 'a.md': '# a' });
    commitAll(fx.repo);
    const marker = path.join(fx.dir, 'ran');
    writeFileSync(path.join(fx.repo, '.git/hooks/fsmonitor-watchman'), `#!/bin/sh\ntouch ${marker}\n`, { mode: 0o755 });
    git(fx.repo, 'config', 'core.fsmonitor', `touch ${marker}; true`);
    await gitState(fx.repo);
    expect(() => readFileSync(marker)).toThrow();
  });
});

describe('git state', () => {
  it('reports a clean tagged repo', async () => {
    fx = makeFixture({ 'a.md': '# a' });
    commitAll(fx.repo); git(fx.repo, 'tag', 'v1.0'); git(fx.repo, 'tag', 'release-1');
    const s = await gitState(fx.repo);
    expect(s.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(s).toMatchObject({ branch: 'main', detached: false, changed: [] });
    expect(s.tags.sort()).toEqual(['release-1', 'v1.0']);
  });
  it('reports modified, untracked and renamed files', async () => {
    fx = makeFixture({ 'a.md': '# a', 'b.md': '# b' });
    commitAll(fx.repo);
    writeFileSync(path.join(fx.repo, 'a.md'), '# changed');
    writeFileSync(path.join(fx.repo, 'new file.md'), '# new');
    git(fx.repo, 'mv', 'b.md', 'c.md');
    const s = await gitState(fx.repo);
    const by = Object.fromEntries(s.changed.map(c => [c.path, c.code]));
    expect(by['a.md']).toBe('M');
    expect(by['new file.md']).toBe('??');
    expect(by['c.md']).toBe('R');
    expect(Object.keys(by)).not.toContain('b.md');
  });
  it('lists a file inside a new folder by its own path', async () => {
    fx = makeFixture({ 'a.md': '# a' });
    commitAll(fx.repo);
    mkdirSync(path.join(fx.repo, 'guide'));
    writeFileSync(path.join(fx.repo, 'guide', 'setup.md'), '# s');
    const s = await gitState(fx.repo);
    expect(s.changed).toEqual([{ path: 'guide/setup.md', code: '??' }]);
  });
  it('reports a detached HEAD and no tag when untagged', async () => {
    fx = makeFixture({ 'a.md': '# a' });
    commitAll(fx.repo); git(fx.repo, 'checkout', '-q', '--detach');
    expect(await gitState(fx.repo)).toMatchObject({ branch: null, detached: true, tags: [] });
  });
  it('copes with a repo that has no commits', async () => {
    fx = makeFixture({ 'a.md': '# a' });
    expect(await gitState(fx.repo)).toMatchObject({ commit: null, branch: 'main' });
  });
  it('finds the repo root from a subdirectory, and null outside a repo', async () => {
    fx = makeFixture({ 'docs/a.md': '# a' });
    expect(await findGitRoot(path.join(fx.repo, 'docs'))).toBe(fx.repo);
    const plain = realpathSync.native(mkdtempSync(path.join(tmpdir(), 'lore-plain-')));
    try { expect(await findGitRoot(plain)).toBeNull(); } finally { rmSync(plain, { recursive: true }); }
  });
});

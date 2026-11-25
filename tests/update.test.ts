import { describe, expect, it } from 'vitest';
import { cpSync, mkdirSync, readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { git } from './helpers.ts';
import { scratchDir } from './tmp.ts';

/** A copy of lore's launcher inside a throwaway clone, with an installer that only leaves a note, so no network or build is needed. */
function setup() {
  const dir = scratchDir('lore-update-');
  const origin = path.join(dir, 'origin'), copy = path.join(dir, 'copy');
  mkdirSync(origin);
  git(origin, 'init', '-q', '-b', 'main');
  mkdirSync(path.join(origin, 'bin'));
  cpSync('bin/lore.mjs', path.join(origin, 'bin/lore.mjs'));
  writeFileSync(path.join(origin, 'package.json'), '{ "name": "lore", "version": "1.0.0", "type": "module" }\n');
  writeFileSync(path.join(origin, 'install.sh'), '#!/bin/sh\ncd "$(dirname "$0")"\necho "installed with: $*" > installed.txt\n');
  chmodSync(path.join(origin, 'install.sh'), 0o755);
  git(origin, 'add', '-A'); git(origin, 'commit', '-q', '-m', 'one');
  git(dir, 'clone', '-q', origin, copy);
  const run = (...args: string[]) => spawnSync('node', [path.join(copy, 'bin/lore.mjs'), ...args], { encoding: 'utf8' });
  const publish = () => { writeFileSync(path.join(origin, 'package.json'), '{ "name": "lore", "version": "1.0.1", "type": "module" }\n'); git(origin, 'commit', '-qam', 'two'); };
  return { origin, copy, run, publish };
}

describe.skipIf(process.platform === 'win32')('lore --version and lore update', () => {
  it('says its version and commit', () => {
    const { run } = setup();
    expect(run('--version').stdout).toMatch(/^lore 1\.0\.0 \([0-9a-f]{7,}\)\n$/);
  });
  it('says when it is up to date, and when there is something new, without changing anything', () => {
    const { run, publish, copy } = setup();
    expect(run('update', '--check').stdout).toBe('lore is up to date.\n');
    publish();
    const r = run('update', '--check');
    expect(r.stdout).toBe('1 new change to install. Run: lore update\n');
    expect(readFileSync(path.join(copy, 'package.json'), 'utf8')).toContain('1.0.0');
  });
  it('pulls and runs the installer, passing its options on', () => {
    const { run, publish, copy } = setup();
    publish();
    const r = run('update', '--bin-dir', '/somewhere');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('Updated. Installing...');
    expect(readFileSync(path.join(copy, 'package.json'), 'utf8')).toContain('1.0.1');
    expect(readFileSync(path.join(copy, 'installed.txt'), 'utf8')).toBe('installed with: --bin-dir /somewhere\n');
  });
  it('does nothing when there is nothing new, and refuses with local changes or without a clone', () => {
    const { run, copy, publish } = setup();
    expect(run('update').stdout).toBe('lore is up to date.\n');
    expect(existsSync(path.join(copy, 'installed.txt'))).toBe(false);
    publish();
    writeFileSync(path.join(copy, 'package.json'), '{ "name": "lore", "version": "9", "type": "module" }\n');
    const dirty = run('update');
    expect(dirty.status).toBe(1);
    expect(dirty.stderr).toContain('local changes');
    const loose = scratchDir('lore-loose-');
    mkdirSync(path.join(loose, 'bin'));
    cpSync('bin/lore.mjs', path.join(loose, 'bin/lore.mjs'));
    writeFileSync(path.join(loose, 'package.json'), '{ "version": "1.0.0" }');
    const r = spawnSync('node', [path.join(loose, 'bin/lore.mjs'), 'update'], { encoding: 'utf8' });
    expect(r.stderr).toContain('not a git clone');
  });
});

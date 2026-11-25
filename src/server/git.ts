// The only place git is run. Read-only by construction: see ALLOWED.
import { execFile } from 'node:child_process';
import { devNull } from 'node:os';
import path from 'node:path';
import type { GitState } from '../shared/api.ts';

/** Every git subcommand the tool may run. Adding one needs a PLAN.md change. */
export const ALLOWED = ['rev-parse', 'symbolic-ref', 'tag', 'status'] as const;
type Sub = (typeof ALLOWED)[number];

export function runGit(cwd: string, sub: Sub, args: string[] = []): Promise<string> {
  if (!(ALLOWED as readonly string[]).includes(sub)) {
    return Promise.reject(new Error(`git ${sub} is not permitted`));
  }
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' };
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_NAMESPACE']) delete env[k];
  return new Promise((resolve, reject) => {
    execFile('git', [
      '--no-optional-locks', '--no-pager',
      '-c', 'core.fsmonitor=false',        // a repo's own config must not run programs
      '-c', `core.hooksPath=${devNull}`,
      '-C', cwd, sub, ...args,
    ], { env, timeout: 10_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true }, (err, stdout) => {
      if (err) reject(err); else resolve(stdout);
    });
  });
}

const attempt = async (cwd: string, sub: Sub, args: string[]) => {
  try { return (await runGit(cwd, sub, args)).trim(); } catch { return null; }
};

export async function findGitRoot(dir: string): Promise<string | null> {
  const out = await attempt(dir, 'rev-parse', ['--show-toplevel']);
  return out ? path.normalize(out) : null;   // git prints forward slashes on Windows
}

const MAX_CHANGES = 500;

export async function gitState(root: string): Promise<GitState> {
  const [commit, branch, tags, status] = await Promise.all([
    attempt(root, 'rev-parse', ['HEAD']),
    attempt(root, 'symbolic-ref', ['--short', 'HEAD']),
    attempt(root, 'tag', ['--points-at', 'HEAD']),
    runGit(root, 'status', ['--porcelain=v1', '-z', '--untracked-files=all']).catch(() => ''),
  ]);
  const changed: GitState['changed'] = [];
  const parts = status.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (!entry || entry.length < 4) continue;
    const code = entry.slice(0, 2);
    if (code[0] === 'R' || code[0] === 'C') i++;      // skip the original path of a rename
    changed.push({ path: entry.slice(3), code: code.trim() || '?' });
  }
  return {
    commit: commit || null,
    branch: branch || null,
    detached: !branch,
    tags: tags ? tags.split('\n').filter(Boolean) : [],
    changed: changed.slice(0, MAX_CHANGES),
    truncated: changed.length > MAX_CHANGES,
  };
}

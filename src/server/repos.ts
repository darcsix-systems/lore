import { readFile, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { TreeNode } from '../shared/api.ts';
import { findGitRoot } from './git.ts';
import { docKind } from './kinds.ts';

export interface Repo { id: string; name: string; root: string; isGit: boolean }

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+|-+$/g, '') || 'repo';

async function configuredId(root: string): Promise<string | null> {
  try {
    const text = await readFile(path.join(root, '.docs.yaml'), 'utf8');
    const id = text.match(/^id:\s*["']?([^\s"'#]+)/m)?.[1];
    return id && ID_RE.test(id) ? id : null;
  } catch { return null; }
}

/** Opens each directory as a repo, using its enclosing git repo when there is one. */
export async function openRepos(dirs: string[]): Promise<Repo[]> {
  const repos: Repo[] = [];
  for (const dir of dirs) {
    const start = await realpath(path.resolve(dir));
    const gitRoot = await findGitRoot(start);
    const root = await realpath(gitRoot ?? start);
    if (repos.some(r => r.root === root)) continue;
    let id = (await configuredId(root)) ?? slug(path.basename(root));
    const base = id;
    for (let n = 2; repos.some(r => r.id === id); n++) id = `${base}-${n}`;
    repos.push({ id, name: path.basename(root), root, isGit: gitRoot !== null });
  }
  return repos;
}

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'vendor']);
const MAX_FILES = 20_000;
const MAX_DEPTH = 24;

/** Lists documents. Symlinks, hidden directories and build output are skipped. */
export async function buildTree(repo: Repo): Promise<TreeNode[]> {
  let count = 0;
  const walk = async (rel: string, depth: number): Promise<TreeNode[]> => {
    if (depth > MAX_DEPTH) return [];
    let entries;
    try { entries = await readdir(path.join(repo.root, rel), { withFileTypes: true }); } catch { return []; }
    const dirs: TreeNode[] = [], files: TreeNode[] = [];
    for (const e of entries) {
      if (e.isSymbolicLink() || e.name.startsWith('.')) continue;
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        const children = await walk(childRel, depth + 1);
        if (children.length) dirs.push({ name: e.name, path: childRel, type: 'dir', children });
      } else if (e.isFile()) {
        const kind = docKind(e.name);
        if (kind && count++ < MAX_FILES) files.push({ name: e.name, path: childRel, type: 'file', kind });
      }
    }
    const byName = (a: TreeNode, b: TreeNode) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    return [...dirs.sort(byName), ...files.sort(byName)];
  };
  return walk('', 0);
}

import { readFile, readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import type { NotClonedRepo, RepoTier, TreeNode } from '../shared/api.ts';
import { findGitRoot } from './git.ts';
import { docKind } from './kinds.ts';

export interface Repo {
  id: string;
  name: string;
  root: string;
  isGit: boolean;
  /** How this repo came to be open. */
  tier: RepoTier;
  /** Listed in the team config. */
  team: boolean;
  /** The id comes from .lore.yaml (stable across machines), not the folder name. */
  hasId: boolean;
  /** Glob patterns from .lore.yaml `paths`; empty means the whole repo. */
  scope: string[];
}

export const REPO_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+|-+$/g, '') || 'repo';

/**
 * Reads .lore.yaml. The file belongs to an untrusted repo, so only `id` and `paths` are
 * looked at, both are validated, and anything else in it is ignored.
 */
export async function readRepoConfig(root: string): Promise<{ id: string | null; paths: string[] }> {
  try {
    const raw = parse(await readFile(path.join(root, '.lore.yaml'), 'utf8'), { maxAliasCount: 0 }) as Record<string, unknown> | null;
    const id = typeof raw?.id === 'string' && REPO_ID_RE.test(raw.id) ? raw.id : null;
    const paths = Array.isArray(raw?.paths)
      ? raw.paths.filter((p): p is string => typeof p === 'string' && p.length > 0 && p.length < 200 && !p.includes('\0')).slice(0, 50)
      : [];
    return { id, paths };
  } catch { return { id: null, paths: [] }; }
}

/** One path segment against one pattern segment: `*` any run of characters, `?` one. Linear in practice, never exponential. */
function segmentMatches(pat: string, text: string): boolean {
  let p = 0, t = 0, star = -1, mark = 0;
  while (t < text.length) {
    if (p < pat.length && pat[p] === '*') { star = p++; mark = t; }
    else if (p < pat.length && (pat[p] === '?' || pat[p] === text[t])) { p++; t++; }
    else if (star >= 0) { p = star + 1; t = ++mark; }
    else return false;
  }
  while (p < pat.length && pat[p] === '*') p++;
  return p === pat.length;
}

/**
 * Glob matching by folder: `*` within a name, a whole `**` segment across any number of folders, `?` one character.
 * A plain folder name covers what is inside it. It does not use regular expressions: patterns come from untrusted
 * repos, and a long run of `**` segments in a regex backtracks without end. Here the work is bounded by patterns x path segments.
 */
export function scopeMatcher(patterns: string[]): (rel: string) => boolean {
  if (patterns.length === 0) return () => true;
  const compiled = patterns.map(p => {
    const segs = p.replace(/^\.?\//, '').split('/').filter(Boolean);
    return segs.filter((s, i) => !(s === '**' && segs[i - 1] === '**'));      // two `**` in a row are one
  });
  const matches = (pat: string[], path: string[]): boolean => {
    const seen = new Set<number>();
    const walk = (i: number, j: number): boolean => {
      if (i === pat.length) return true;                                      // the pattern named a folder: all inside it counts
      const key = i * (path.length + 1) + j;
      if (seen.has(key)) return false;
      seen.add(key);
      if (pat[i] === '**') {
        for (let k = j; k <= path.length; k++) if (walk(i + 1, k)) return true;
        return false;
      }
      return j < path.length && segmentMatches(pat[i]!, path[j]!) && walk(i + 1, j + 1);
    };
    return walk(0, 0);
  };
  return rel => { const segs = rel.split('/').filter(Boolean); return compiled.some(c => matches(c, segs)); };
}

/** A folder may be given with a leading ~. */
export function expandHome(p: string, home = process.env.HOME ?? process.env.USERPROFILE ?? ''): string {
  return home && (p === '~' || p.startsWith('~/') || p.startsWith('~\\')) ? path.join(home, p.slice(1)) : p;
}

const isDir = async (p: string) => { try { return (await stat(p)).isDirectory(); } catch { return false; } };

export interface RepoSources {
  /** The folder `lore` was run for, if any. */
  current?: string;
  /** --repo folders: gone when the process exits. */
  session?: string[];
}
export interface RepoSettings { repos: string[]; workspace: string | null }
export interface TeamRepo { id: string; url: string }

/**
 * Every repo that is open, from all four tiers. Held in memory, so session repos vanish with the process.
 * The first tier to name a folder wins: current, then session, then the person's list, then the workspace.
 */
export class RepoRegistry {
  private session: string[];
  private current: string | undefined;
  private snapshot: { repos: Repo[]; notCloned: NotClonedRepo[]; problems: string[] } = { repos: [], notCloned: [], problems: [] };
  private readonly settings: () => Promise<RepoSettings>;
  private readonly team: TeamRepo[];
  private readonly teamProblems: string[];

  constructor(opts: RepoSources & { settings?: () => Promise<RepoSettings>; team?: TeamRepo[]; teamProblems?: string[] }) {
    this.current = opts.current;
    this.session = [...(opts.session ?? [])];
    this.settings = opts.settings ?? (async () => ({ repos: [], workspace: null }));
    this.team = opts.team ?? [];
    this.teamProblems = opts.teamProblems ?? [];
  }

  get repos() { return this.snapshot.repos; }
  get notCloned() { return this.snapshot.notCloned; }
  get problems() { return this.snapshot.problems; }
  find(id: string) { return this.snapshot.repos.find(r => r.id === id); }

  async addSession(dir: string): Promise<Repo> {
    const abs = path.resolve(expandHome(dir));
    if (!(await isDir(abs))) throw new RepoError(`Not a folder: ${dir}`);
    if (!this.session.includes(abs)) this.session.push(abs);
    await this.refresh();
    const real = await this.rootOf(abs);
    const repo = this.snapshot.repos.find(r => r.root === real.root);
    if (!repo) throw new RepoError('Could not open that folder');
    return repo;
  }
  /** Stops showing a temporary repo. Returns false if it was not one. */
  async dropSession(root: string): Promise<boolean> {
    const keep: string[] = [];
    for (const d of this.session) {
      const same = await this.rootOf(d).then(r => r.root === root, () => false);
      if (!same) keep.push(d);
    }
    const dropped = keep.length !== this.session.length;
    this.session = keep;
    if (dropped) await this.refresh();
    return dropped;
  }

  private async rootOf(dir: string): Promise<{ root: string; isGit: boolean }> {
    const start = await realpath(dir);
    const gitRoot = await findGitRoot(start);
    return { root: await realpath(gitRoot ?? start), isGit: gitRoot !== null };
  }

  /** Re-reads the person's settings and scans the workspace. Cheap enough to run on every repo listing. */
  async refresh(): Promise<void> {
    const problems: string[] = [...this.teamProblems];
    const cfg = await this.settings();
    const candidates: Array<{ dir: string; tier: RepoTier; scanned?: boolean }> = [];
    if (this.current) candidates.push({ dir: this.current, tier: 'current' });
    for (const dir of this.session) candidates.push({ dir, tier: 'session' });
    for (const dir of cfg.repos) candidates.push({ dir, tier: 'user' });
    if (cfg.workspace) {
      const ws = path.resolve(expandHome(cfg.workspace));
      try {
        const names = (await readdir(ws, { withFileTypes: true })).filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => e.name).sort();
        for (const name of names) {
          // A git checkout has a .git entry. Folders reached through symlinks are not followed.
          if (await stat(path.join(ws, name, '.git')).then(() => true, () => false)) candidates.push({ dir: path.join(ws, name), tier: 'user', scanned: true });
        }
      } catch { problems.push(`Workspace folder not found: ${cfg.workspace}`); }
    }

    const teamIds = new Set(this.team.map(t => t.id));
    const repos: Repo[] = [];
    for (const { dir, tier, scanned } of candidates) {
      let located;
      try { located = await this.rootOf(path.resolve(expandHome(dir))); }
      catch { if (!scanned) problems.push(`Folder not found: ${dir}`); continue; }
      const { root, isGit } = located;
      if (repos.some(r => r.root === root)) continue;
      const conf = await readRepoConfig(root);
      let id = conf.id ?? slug(path.basename(root));
      const base = id;
      for (let n = 2; repos.some(r => r.id === id); n++) id = `${base}-${n}`;
      repos.push({ id, name: conf.id ?? path.basename(root), root, isGit, tier, team: teamIds.has(id), hasId: conf.id !== null, scope: conf.paths });
    }
    const notCloned = this.team.filter(t => !repos.some(r => r.id === t.id))
      .map(t => ({ id: t.id, url: t.url, command: `git clone ${t.url}` }));
    this.snapshot = { repos, notCloned, problems };
  }
}

export class RepoError extends Error {
  status: 400 | 403 | 404;
  constructor(message: string, status: 400 | 403 | 404 = 400) { super(message); this.status = status; }
}

export const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', 'target', 'vendor']);
const MAX_FILES = 20_000;
const MAX_DEPTH = 24;

/** Lists documents. Symlinks, hidden directories and build output are skipped, and `.lore.yaml` paths limit the rest. */
export async function buildTree(repo: Repo): Promise<TreeNode[]> {
  let count = 0;
  const inScope = scopeMatcher(repo.scope);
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
        if (kind && inScope(childRel) && count++ < MAX_FILES) files.push({ name: e.name, path: childRel, type: 'file', kind });
      }
    }
    const byName = (a: TreeNode, b: TreeNode) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    return [...dirs.sort(byName), ...files.sort(byName)];
  };
  return walk('', 0);
}

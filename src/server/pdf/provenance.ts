import { findGitRoot, runGit } from '../git.ts';
import { PdfError } from './errors.ts';

export interface Provenance {
  /** The repo's .lore.yaml id, or its folder name when it has none. */
  repo: string;
  /** Path of the document inside the repo. */
  path: string;
  commit: string;
  /** "detached" when HEAD is not on a branch. */
  branch: string;
  /** Tags that point exactly at this commit, comma separated; blank when there are none. */
  tag: string;
  status: 'clean' | 'draft';
}

export interface GitFacts { commit: string; branch: string; tag: string }

const attempt = async (cwd: string, sub: 'rev-parse' | 'symbolic-ref' | 'tag', args: string[]) => {
  try { return (await runGit(cwd, sub, args)).trim(); } catch { return null; }
};

/** What the PDF will say about where it came from. Refuses when the source can't be identified. */
export async function readGitFacts(root: string): Promise<GitFacts> {
  if (!(await findGitRoot(root))) throw new PdfError('This folder is not a git repository, so a PDF made from it could not be traced back to its source.');
  const commit = await attempt(root, 'rev-parse', ['HEAD']);
  if (!commit) throw new PdfError('This repository has no commits yet, so a PDF made from it could not be traced back to its source.');
  const branch = await attempt(root, 'symbolic-ref', ['--short', 'HEAD']);
  const tags = await attempt(root, 'tag', ['--points-at', 'HEAD']);
  return { commit, branch: branch || 'detached', tag: (tags ?? '').split('\n').filter(Boolean).sort().join(', ') };
}

/**
 * Which of these files differ from the commit: modified, staged, untracked or ignored.
 * An untracked or ignored file is in no commit, so a PDF that used it can't be reproduced from its hash.
 * `:(literal)` stops a file name from being read as a pattern.
 */
export async function changedFiles(root: string, paths: string[]): Promise<string[]> {
  if (paths.length === 0) return [];
  const out = await runGit(root, 'status', ['--porcelain=v1', '-z', '--ignored', '--', ...paths.map(p => `:(literal)${p}`)]);
  const changed: string[] = [];
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (!entry || entry.length < 4) continue;
    if (entry[0] === 'R' || entry[0] === 'C') i++;
    changed.push(entry.slice(3));
  }
  return changed;
}

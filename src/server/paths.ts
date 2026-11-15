import { realpath } from 'node:fs/promises';
import path from 'node:path';

export class PathError extends Error {
  readonly status: 400 | 403 | 404 | 409;
  constructor(message: string, status: 400 | 403 | 404 | 409 = 400) { super(message); this.status = status; }
}

/** Splits a repo-relative URL-style path into safe segments, or throws. */
export function parseRelPath(input: string): string[] {
  if (input.includes('\0') || input.includes('\\')) throw new PathError('Invalid path');
  if (input.startsWith('/')) throw new PathError('Invalid path');
  const segments: string[] = [];
  for (const s of input.split('/')) {
    if (s === '' || s === '.') continue;
    if (s === '..') throw new PathError('Path leaves the repository', 403);
    if (/^[a-zA-Z]:/.test(s)) throw new PathError('Invalid path');
    if (s.toLowerCase() === '.git') throw new PathError('Not available', 403);
    segments.push(s);
  }
  return segments;
}

/** True when `p` is `root` or something under it. Both must already be real paths. */
export const inside = (root: string, p: string) => p === root || p.startsWith(root + path.sep);

/**
 * Resolves a repo-relative path to a real file inside the repo.
 * Follows symlinks and rejects anything that ends up outside `rootReal`
 * or inside `.git`. `rootReal` must already be a realpath.
 */
export async function resolveSafe(rootReal: string, rel: string): Promise<{ abs: string; rel: string }> {
  const segments = parseRelPath(rel);
  const candidate = path.join(rootReal, ...segments);
  let real: string;
  try { real = await realpath(candidate); }
  catch { throw new PathError('Not found', 404); }
  if (!inside(rootReal, real)) throw new PathError('Path leaves the repository', 403);
  const relReal = path.relative(rootReal, real);
  if (relReal.split(path.sep).some(s => s.toLowerCase() === '.git')) throw new PathError('Not available', 403);
  return { abs: real, rel: relReal.split(path.sep).join('/') };
}

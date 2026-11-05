import type { DocResponse, GitState, RepoInfo, ThemeResponse, TreeNode } from '../shared/api.ts';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) {
    let message = res.statusText;
    try { message = ((await res.json()) as { error?: string }).error ?? message; } catch { /* not JSON */ }
    throw new ApiError(message, res.status);
  }
  return res.json() as Promise<T>;
}

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export const api = {
  repos: () => get<Array<RepoInfo & { git: GitState | null }>>('/api/repos'),
  theme: () => get<ThemeResponse>('/api/theme'),
  tree: (repo: string) => get<TreeNode[]>(`/api/tree/${encodeURIComponent(repo)}`),
  git: (repo: string) => get<GitState | null>(`/api/git/${encodeURIComponent(repo)}`),
  doc: (repo: string, path: string) => get<DocResponse>(`/api/doc/${encodeURIComponent(repo)}/${enc(path)}`),
};

export const viewUrl = (repo: string, path: string, hash = '') =>
  `/view/${encodeURIComponent(repo)}/${enc(path)}${hash}`;

export function parseLocation(loc: Pick<Location, 'pathname' | 'hash'> = location): { repo?: string; path?: string; hash: string } {
  const m = /^\/view\/([^/]+)(?:\/(.*))?$/.exec(loc.pathname);
  if (!m) return { hash: loc.hash };
  try { return { repo: decodeURIComponent(m[1]!), path: m[2] ? decodeURIComponent(m[2]) : undefined, hash: loc.hash }; }
  catch { return { hash: loc.hash }; }
}

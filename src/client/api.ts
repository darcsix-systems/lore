import type { ChangeEvent, ConflictResponse, DocResponse, GitState, ImageResponse, SaveResponse, SearchResponse, SourceResponse, RepoInfo, RepoOverview, ThemeState, TreeNode } from '../shared/api.ts';
import type { ResolvedTheme, ThemeDef } from '../shared/theme.ts';

export type RepoRow = RepoInfo & { git: GitState | null };

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...init });
  if (!res.ok) {
    let message = res.statusText;
    try { message = ((await res.json()) as { error?: string }).error ?? message; } catch { /* not JSON */ }
    throw new ApiError(message, res.status);
  }
  return res.json() as Promise<T>;
}

const get = <T,>(url: string) => request<T>(url);
const send = <T,>(method: 'POST' | 'PUT' | 'DELETE', url: string, body?: unknown) =>
  request<T>(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

export const api = {
  repos: () => get<RepoRow[]>('/api/repos'),
  repoOverview: () => get<RepoOverview>('/api/repo-overview'),
  addRepo: (path: string, keep: boolean) => send<RepoRow[]>('POST', '/api/repos', { path, keep }),
  keepRepo: (id: string) => send<RepoRow[]>('POST', `/api/repos/${encodeURIComponent(id)}/keep`),
  removeRepo: (id: string) => send<RepoRow[]>('DELETE', `/api/repos/${encodeURIComponent(id)}`),
  setWorkspace: (path: string | null) => send<{ repos: RepoRow[]; overview: RepoOverview }>('PUT', '/api/workspace', { path }),
  theme: () => get<ThemeState>('/api/theme'),
  themeDetail: (id: string) => get<{ def: ThemeDef; resolved: ResolvedTheme; source: 'built-in' | 'user' }>(`/api/themes/${encodeURIComponent(id)}`),
  selectTheme: (id: string | null) => send<ThemeState>('PUT', '/api/theme/selection', { id }),
  saveTheme: (def: ThemeDef) => send<ThemeState>('PUT', `/api/themes/${encodeURIComponent(def.id)}`, def),
  deleteTheme: (id: string) => send<ThemeState>('DELETE', `/api/themes/${encodeURIComponent(id)}`),
  tree: (repo: string) => get<TreeNode[]>(`/api/tree/${encodeURIComponent(repo)}`),
  git: (repo: string) => get<GitState | null>(`/api/git/${encodeURIComponent(repo)}`),
  search: (q: string, repo?: string) => get<SearchResponse>(`/api/search?q=${encodeURIComponent(q)}${repo ? `&repo=${encodeURIComponent(repo)}` : ''}`),
  source: (repo: string, path: string) => get<SourceResponse>(`/api/source/${encodeURIComponent(repo)}/${enc(path)}`),
  preview: (repo: string, path: string, source: string) => send<DocResponse>('POST', `/api/preview/${encodeURIComponent(repo)}/${enc(path)}`, { source }),
  doc: (repo: string, path: string) => get<DocResponse>(`/api/doc/${encodeURIComponent(repo)}/${enc(path)}`),
};

export interface PdfResult { blob: Blob; filename: string; status: 'clean' | 'draft'; warnings: string[] }

/** Asks the server to make a PDF of one document. */
export async function exportPdf(repo: string, path: string): Promise<PdfResult> {
  const res = await fetch(`/api/pdf/${encodeURIComponent(repo)}/${enc(path)}`, { method: 'POST', credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) {
    let message = res.statusText;
    try { message = ((await res.json()) as { error?: string }).error ?? message; } catch { /* not JSON */ }
    throw new ApiError(message, res.status);
  }
  let warnings: string[] = [];
  try { warnings = JSON.parse(decodeURIComponent(res.headers.get('X-Docs-Warnings') ?? '[]')) as string[]; } catch { /* none */ }
  const filename = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'document.pdf';
  return { blob: await res.blob(), filename, status: res.headers.get('X-Docs-Status') === 'draft' ? 'draft' : 'clean', warnings };
}

export const viewUrl = (repo: string, path: string, hash = '') =>
  `/view/${encodeURIComponent(repo)}/${enc(path)}${hash}`;

export function parseLocation(loc: Pick<Location, 'pathname' | 'hash'> = location): { repo?: string; path?: string; hash: string } {
  const m = /^\/view\/([^/]+)(?:\/(.*))?$/.exec(loc.pathname);
  if (!m) return { hash: loc.hash };
  try { return { repo: decodeURIComponent(m[1]!), path: m[2] ? decodeURIComponent(m[2]) : undefined, hash: loc.hash }; }
  catch { return { hash: loc.hash }; }
}

/** Raised by `saveSource` when the file changed on disk after it was loaded. */
export class ConflictError extends Error {
  current: ConflictResponse['conflict'];
  constructor(current: ConflictResponse['conflict']) { super('The file changed on disk since you opened it'); this.current = current; }
}

export async function saveSource(repo: string, path: string, source: string, baseHash: string, overwrite = false): Promise<SaveResponse> {
  const res = await fetch(`/api/source/${encodeURIComponent(repo)}/${enc(path)}`, {
    method: 'PUT', credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source, baseHash, overwrite }),
  });
  if (res.status === 409) throw new ConflictError(((await res.json()) as ConflictResponse).conflict);
  if (!res.ok) {
    let message = res.statusText;
    try { message = ((await res.json()) as { error?: string }).error ?? message; } catch { /* not JSON */ }
    throw new ApiError(message, res.status);
  }
  return res.json() as Promise<SaveResponse>;
}

export async function uploadImage(repo: string, docPath: string, file: Blob, name: string): Promise<ImageResponse> {
  const res = await fetch(`/api/image/${encodeURIComponent(repo)}/${enc(docPath)}`, {
    method: 'POST', credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Docs-Filename': encodeURIComponent(name) }, body: file,
  });
  if (!res.ok) {
    let message = res.statusText;
    try { message = ((await res.json()) as { error?: string }).error ?? message; } catch { /* not JSON */ }
    throw new ApiError(message, res.status);
  }
  return res.json() as Promise<ImageResponse>;
}

/** Follows changes made outside the app. The browser reconnects by itself if the stream drops. */
export function watchChanges(repo: string, path: string | undefined, onChange: (e: ChangeEvent) => void): () => void {
  const source = new EventSource(`/api/events/${encodeURIComponent(repo)}/${path ? enc(path) : ''}`);
  source.onmessage = m => { try { onChange(JSON.parse(m.data) as ChangeEvent); } catch { /* ignore */ } };
  return () => source.close();
}

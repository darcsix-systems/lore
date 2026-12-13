import type { ChangeEvent, ConflictResponse, DocResponse, FollowDocResponse, FollowState, GitState, ImageResponse, SaveResponse, SearchResponse, SourceResponse, RepoInfo, RepoOverview, ThemeState, TreeNode } from '../shared/api.ts';
import type { ResolvedTheme, ThemeDef } from '../shared/theme.ts';

export type RepoRow = RepoInfo & { git: GitState | null };

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

/** Returns the response if it succeeded, otherwise throws an ApiError carrying the server's message. */
async function ok(res: Response): Promise<Response> {
  if (res.ok) return res;
  let message = res.statusText;
  try { message = ((await res.json()) as { error?: string }).error ?? message; } catch { /* not JSON */ }
  throw new ApiError(message, res.status);
}
const call = (url: string, init: RequestInit = {}) => fetch(url, { credentials: 'same-origin', cache: 'no-store', ...init });
const request = async <T,>(url: string, init: RequestInit = {}): Promise<T> => (await ok(await call(url, init))).json() as Promise<T>;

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
  imageFolder: () => get<{ folder: string; default: string }>('/api/settings/images'),
  setImageFolder: (folder: string | null) => send<{ folder: string; default: string }>('PUT', '/api/settings/images', { folder }),
  createFile: (repo: string, path: string) => send<{ path: string; kind: 'markdown' | 'asciidoc' }>('POST', `/api/files/${encodeURIComponent(repo)}`, { path }),
  renameFile: (repo: string, from: string, to: string, links?: Array<{ path: string; hash: string }>) =>
    send<{ path: string; from: string; links?: { updated: string[]; skipped: Array<{ path: string; reason: string }> } }>('POST', `/api/rename/${encodeURIComponent(repo)}`, { from, to, links }),
  /** What a rename would do to the links in the repo: the documents that would change, with a few of the edits. Changes nothing. */
  /** Draws one diagram's text alone, for the editor's popover. Changes nothing. */
  diagram: (lang: string, source: string) => send<{ html?: string; error?: string; line?: number; warnings: string[] }>('POST', '/api/diagram', { lang, source }),
  renameLinks: (repo: string, from: string, to: string) =>
    send<{ files: Array<{ path: string; hash: string; count: number; edits: Array<{ line: number; before: string; after: string }> }>; skipped: number }>('POST', `/api/rename/${encodeURIComponent(repo)}/links`, { from, to }),
  search: (q: string, repo?: string) => get<SearchResponse>(`/api/search?q=${encodeURIComponent(q)}${repo ? `&repo=${encodeURIComponent(repo)}` : ''}`),
  source: (repo: string, path: string) => get<SourceResponse>(`/api/source/${encodeURIComponent(repo)}/${enc(path)}`),
  preview: (repo: string, path: string, source: string) => send<DocResponse>('POST', `/api/preview/${encodeURIComponent(repo)}/${enc(path)}`, { source }),
  doc: (repo: string, path: string) => get<DocResponse>(`/api/doc/${encodeURIComponent(repo)}/${enc(path)}`),
};

export interface PdfResult { blob: Blob; filename: string; status: 'clean' | 'draft'; warnings: string[] }

/** Asks the server to make a PDF of one document. */
export async function exportPdf(repo: string, path: string): Promise<PdfResult> {
  const res = await ok(await call(`/api/pdf/${encodeURIComponent(repo)}/${enc(path)}`, { method: 'POST' }));
  let warnings: string[] = [];
  try { warnings = JSON.parse(decodeURIComponent(res.headers.get('X-Lore-Warnings') ?? '[]')) as string[]; } catch { /* none */ }
  const filename = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'document.pdf';
  return { blob: await res.blob(), filename, status: res.headers.get('X-Lore-Status') === 'draft' ? 'draft' : 'clean', warnings };
}

/** Asks the server for one timeline or timing diagram of a document as a standalone file. `number` counts from 1. */
export async function exportTimelineFile(repo: string, path: string, number: number, format: 'html' | 'svg' | 'png', scheme: 'auto' | 'light' | 'dark', key: string, kind: 'timeline' | 'timing' | 'register' | 'memory' | 'block' | 'state' | 'logic' = 'timeline'): Promise<{ blob: Blob; filename: string }> {
  const res = await ok(await call(`/api/${kind}/${encodeURIComponent(repo)}/${enc(path)}?n=${number}&key=${encodeURIComponent(key)}&format=${format}&scheme=${scheme}`, { method: 'POST' }));
  const filename = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `${kind}.${format}`;
  return { blob: await res.blob(), filename };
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
  const res = await call(`/api/source/${encodeURIComponent(repo)}/${enc(path)}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ source, baseHash, overwrite }),
  });
  if (res.status === 409) throw new ConflictError(((await res.json()) as ConflictResponse).conflict);
  return (await ok(res)).json() as Promise<SaveResponse>;
}

export async function uploadImage(repo: string, docPath: string, file: Blob, name: string): Promise<ImageResponse> {
  const res = await call(`/api/image/${encodeURIComponent(repo)}/${enc(docPath)}`, {
    method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream', 'X-Lore-Filename': encodeURIComponent(name) }, body: file,
  });
  return (await ok(res)).json() as Promise<ImageResponse>;
}

/**
 * The follow page's stream: which document the editor is on, and where. `onLost` runs whenever the connection drops (the browser
 * then retries by itself, and the next message means it is back). The stream is closed once the editor has gone.
 */
export function watchFollow(onState: (s: FollowState) => void, onLost: () => void): () => void {
  const source = new EventSource('/api/follow/events');
  source.onmessage = m => {
    let s: FollowState;
    try { s = JSON.parse(m.data) as FollowState; } catch { return; }
    if (s.ended) source.close();
    onState(s);
  };
  source.onerror = () => { onLost(); };
  return () => source.close();
}
export const followDoc = () => request<FollowDocResponse>('/api/follow/doc');

/** Follows changes made outside the app. The browser reconnects by itself if the stream drops. */
export function watchChanges(repo: string, path: string | undefined, onChange: (e: ChangeEvent) => void): () => void {
  const source = new EventSource(`/api/events/${encodeURIComponent(repo)}/${path ? enc(path) : ''}`);
  source.onmessage = m => { try { onChange(JSON.parse(m.data) as ChangeEvent); } catch { /* ignore */ } };
  return () => source.close();
}

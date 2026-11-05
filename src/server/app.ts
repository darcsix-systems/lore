import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import type { Context } from 'hono';
import type { DocResponse, FileStatus, GitState, RepoInfo } from '../shared/api.ts';
import { gitState } from './git.ts';
import { ASSET_TYPES, HTML_TYPE, RAW_EXTRA_TYPES, assetType, docKind } from './kinds.ts';
import { PathError, resolveSafe } from './paths.ts';
import { renderDocument, newContext } from './render/index.ts';
import { buildTree, type Repo } from './repos.ts';
import { COOKIE, RAW_CSP, cookieValue, hostAndOrigin, newSecret, noStore, sameSecret, securityHeaders } from './security.ts';
import { clientFile } from './static.ts';
import { mountThemeRoutes } from './themeRoutes.ts';
import { ThemeError, type ThemeService } from './themes.ts';

const MAX_DOC_BYTES = 2_000_000;

export interface AppOptions {
  repos: Repo[];
  themes: ThemeService;
  clientDir: URL;
  /** Port the server listens on; set before the first request. */
  port: () => number;
  /** The secret in the printed login link. Valid once. */
  token?: string;
  /** The cookie value that proves a browser has logged in. Never printed. */
  session?: string;
  /** How long an unused login link stays valid. */
  linkLifetimeMs?: number;
}

export function createApp(opts: AppOptions) {
  const token = opts.token ?? newSecret();
  const session = opts.session ?? newSecret();
  const linkExpires = Date.now() + (opts.linkLifetimeMs ?? 30 * 60_000);
  let linkUsed = false;
  const rawToken = newSecret();          // capability for the sandboxed document frames
  const app = new Hono();
  const repoById = (id: string) => {
    const r = opts.repos.find(x => x.id === id);
    if (!r) throw new PathError('Unknown repository', 404);
    return r;
  };

  // Short-lived cache so tree and status requests don't each run git.
  const gitCache = new Map<string, { at: number; state: Promise<GitState> }>();
  const gitFor = (repo: Repo, fresh = false) => {
    const hit = gitCache.get(repo.id);
    if (!fresh && hit && Date.now() - hit.at < 1500) return hit.state;
    const state = gitState(repo.root);
    gitCache.set(repo.id, { at: Date.now(), state });
    return state;
  };

  app.use('*', hostAndOrigin({ allowedHosts: () => {
    const p = opts.port();
    return [`127.0.0.1:${p}`, `localhost:${p}`, `[::1]:${p}`];
  } }));
  app.use('*', securityHeaders);

  app.onError((err, c) => {
    if (err instanceof PathError || err instanceof ThemeError) return c.json({ error: err.message }, err.status);
    console.error(err);
    return c.json({ error: 'Internal error' }, 500);
  });

  // ---- Session: the launcher opens /?t=<token>, which sets the cookie. ----
  app.use('/api/*', async (c, next) => {
    noStore(c);
    if (!sameSecret(cookieValue(c.req.header('cookie'), COOKIE), session)) return c.json({ error: 'Not signed in' }, 401);
    await next();
  });

  // ---- API (read-only) ----
  const splitPath = (c: Context, prefix: string): { repo: Repo; rel: string } => {
    const rest = c.req.path.slice(prefix.length);
    const slash = rest.indexOf('/');
    let id: string, rel: string;
    try {
      id = decodeURIComponent(slash < 0 ? rest : rest.slice(0, slash));
      rel = slash < 0 ? '' : decodeURIComponent(rest.slice(slash + 1));
    } catch { throw new PathError('Malformed URL'); }
    return { repo: repoById(id), rel };
  };

  app.get('/api/repos', async c => {
    const infos: Array<RepoInfo & { git: GitState | null }> = await Promise.all(opts.repos.map(async r => ({
      id: r.id, name: r.name, isGit: r.isGit, git: r.isGit ? await gitFor(r) : null,
    })));
    return c.json(infos);
  });
  mountThemeRoutes(app, opts.themes);
  app.get('/api/git/:repo', async c => {
    const repo = repoById(c.req.param('repo'));
    return c.json(repo.isGit ? await gitFor(repo, true) : null);
  });
  app.get('/api/tree/:repo', async c => c.json(await buildTree(repoById(c.req.param('repo')))));

  app.get('/api/doc/*', async c => {
    const { repo, rel } = splitPath(c, '/api/doc/');
    const { abs, rel: safeRel } = await resolveSafe(repo.root, rel);
    const kind = docKind(safeRel);
    if (!kind) throw new PathError('Not a document', 404);
    const info = await stat(abs);
    if (!info.isFile()) throw new PathError('Not a document', 404);
    if (info.size > MAX_DOC_BYTES) return c.json({ error: 'Document is too large to display' }, 413);

    let fileStatus: FileStatus = 'unknown';
    if (repo.isGit) {
      const entry = (await gitFor(repo)).changed.find(ch => ch.path === safeRel);
      fileStatus = !entry ? 'clean' : entry.code === '??' ? 'untracked' : 'modified';
    }
    const base = { repo: repo.id, path: safeRel, mtimeMs: info.mtimeMs, fileStatus };
    const encode = (p: string) => p.split('/').map(encodeURIComponent).join('/');

    if (kind === 'html') {
      const html = await readFile(abs, 'utf8');
      const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim() || path.posix.basename(safeRel);
      const body: DocResponse = { ...base, kind, title, rawUrl: `/raw/${rawToken}/${encodeURIComponent(repo.id)}/${encode(safeRel)}` };
      return c.json(body);
    }
    const source = await readFile(abs, 'utf8');
    const result = await renderDocument(kind, source, newContext(repo.id, repo.root, safeRel));
    const body: DocResponse = { ...base, kind, title: result.title, html: result.html, headings: result.headings, blocked: result.blocked };
    return c.json(body);
  });

  // Images and PDFs referenced from documents. Nothing else is served.
  app.get('/api/asset/*', async c => {
    const { repo, rel } = splitPath(c, '/api/asset/');
    const { abs, rel: safeRel } = await resolveSafe(repo.root, rel);
    const type = assetType(safeRel);
    if (!type) throw new PathError('File type is not served', 403);
    const isImage = type.startsWith('image/');
    return new Response(await readFile(abs), { headers: {
      'Content-Type': type,
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'Content-Disposition': isImage ? 'inline' : `attachment; filename="${path.posix.basename(safeRel).replace(/[^\w.-]/g, '_')}"`,
      'Cache-Control': 'no-store',
    } });
  });

  // ---- Standalone HTML, shown as authored inside a sandboxed frame ----
  app.get('/raw/:token/*', async c => {
    if (!sameSecret(c.req.param('token'), rawToken)) return c.text('Forbidden', 403);
    const { repo, rel } = splitPath(c, `/raw/${c.req.param('token')}/`);
    const { abs, rel: safeRel } = await resolveSafe(repo.root, rel);
    const ext = path.extname(safeRel).toLowerCase();
    const type = docKind(safeRel) === 'html' ? HTML_TYPE : (RAW_EXTRA_TYPES[ext] ?? ASSET_TYPES[ext]);
    if (!type || ext === '.pdf') throw new PathError('File type is not served', 403);
    const headers: Record<string, string> = { 'Content-Type': type, 'Content-Security-Policy': RAW_CSP, 'X-Frame-Options': 'SAMEORIGIN', 'Cache-Control': 'no-store' };
    // The frame has an opaque origin, so fonts need an explicit CORS allowance.
    if (type.startsWith('font/')) headers['Access-Control-Allow-Origin'] = '*';
    return new Response(await readFile(abs), { headers });
  });

  // ---- The client app ----
  app.get('*', async c => {
    const url = new URL(c.req.url);
    if (url.pathname === '/' && url.searchParams.has('t')) {
      // The link is shown in a terminal and passed to the browser launcher, so other users
      // of a shared machine could see it. It works once; the browser then holds a different secret.
      if (!sameSecret(url.searchParams.get('t'), token)) return c.text('This link is not valid. Run `docs` again to get a new one.', 401);
      if (linkUsed || Date.now() > linkExpires) return c.text(`This link ${linkUsed ? 'has already been used' : 'has expired'}. Run \`docs\` again to get a new one.`, 401);
      linkUsed = true;
      c.header('Set-Cookie', `${COOKIE}=${session}; Path=/; HttpOnly; SameSite=Strict`);
      c.header('Cache-Control', 'no-store');
      return c.redirect('/', 302);
    }
    if (c.req.path.startsWith('/api/') || c.req.path.startsWith('/raw/')) return c.json({ error: 'Not found' }, 404);
    // Document URLs (/view/...) are routes of the client app, whatever their file extension.
    const isFile = !url.pathname.startsWith('/view/') && path.posix.extname(url.pathname) !== '';
    const file = await clientFile(opts.clientDir, isFile ? url.pathname : '/index.html');
    if (!file) return c.text('Not found', 404);
    return new Response(file.body, { headers: {
      'Content-Type': file.type,
      'Cache-Control': file.immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    } });
  });

  return { app, token, session };
}

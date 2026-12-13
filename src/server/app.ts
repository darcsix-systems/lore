import { readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type { Context } from 'hono';
import type { ChangeEvent, ConflictResponse, DocResponse, FileStatus, GitState, RepoInfo, RepoOverview } from '../shared/api.ts';
import { gitState } from './git.ts';
import { ASSET_TYPES, HTML_TYPE, MAX_DOC_BYTES, RAW_EXTRA_TYPES, assetType, docKind } from './kinds.ts';
import { PathError, resolveSafe } from './paths.ts';
import { PdfError } from './pdf/errors.ts';
import { exportDocument } from './pdf/export.ts';
import { ExportError, exportTimeline } from './timelines.ts';
import { KIND_NAMES, diagramForLang } from './render/diagrams.ts';
import { toHtml } from 'hast-util-to-html';
import type { PdfTeam } from './pdf/team.ts';
import { renderDocument, newContext } from './render/index.ts';
import { RepoError, buildTree, expandHome, scopeMatcher, type Repo, type RepoRegistry } from './repos.ts';
import { COOKIE, RAW_CSP, cookieValue, hostAndOrigin, newSecret, noStore, sameSecret, securityHeaders } from './security.ts';
import { MAX_QUERY, SearchService } from './search.ts';
import { clientFile } from './static.ts';
import { mountThemeRoutes } from './themeRoutes.ts';
import { ThemeError, type ThemeService } from './themes.ts';
import { ConfigFileError, type UserConfigStore } from './userconfig.ts';
import { DEFAULT_IMAGE_FOLDER, parseImageFolder } from '../shared/imageFolder.ts';
import { applyRelinks, planRelinks } from './relink.ts';
import type { FollowHub } from './follow.ts';
import { ConflictError, MAX_IMAGE_BYTES, createDocument, documentSegments, editableKind, hashSource, readSource, renameDocument, saveDocument, saveImage } from './write.ts';


export interface AppOptions {
  registry: RepoRegistry;
  /** Cover details for PDFs, from the team config. */
  pdf?: Pick<PdfTeam, 'organisation' | 'logo'>;
  /** The person's settings file, shared with the theme service so writes don't race. */
  store: UserConfigStore;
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
  /** Set by `lore lsp`: the documents an editor has open, shown by the follow page. */
  follow?: FollowHub;
}

/** Where a login link leads once it has set the cookie. */
export type LinkTarget = '/' | '/follow';

export function createApp(opts: AppOptions) {
  const token = opts.token ?? newSecret();
  const session = opts.session ?? newSecret();
  const lifetime = opts.linkLifetimeMs ?? 30 * 60_000;
  // Every login link works once. `lore` makes one; `lore lsp` makes a new one each time the editor asks for a preview.
  const links: Array<{ secret: string; expires: number; used: boolean; to: LinkTarget }> = [];
  const newLink = (to: LinkTarget = '/', secret = newSecret()) => { links.push({ secret, expires: Date.now() + lifetime, used: false, to }); return secret; };
  newLink('/', token);
  const rawToken = newSecret();          // capability for the sandboxed document frames
  const app = new Hono();
  const search = new SearchService();
  const repoById = (id: string) => {
    const r = opts.registry.find(id);
    if (!r) throw new PathError('Unknown repository', 404);
    return r;
  };

  // Short-lived cache so tree and status requests don't each run git.
  const gitCache = new Map<string, { at: number; state: Promise<GitState> }>();
  const gitFor = (repo: Repo, fresh = false) => {
    const hit = gitCache.get(repo.root);
    if (!fresh && hit && Date.now() - hit.at < 1500) return hit.state;
    const state = gitState(repo.root);
    gitCache.set(repo.root, { at: Date.now(), state });
    return state;
  };

  app.use('*', hostAndOrigin({ allowedHosts: () => {
    const p = opts.port();
    return [`127.0.0.1:${p}`, `localhost:${p}`, `[::1]:${p}`];
  } }));
  app.use('*', securityHeaders);

  app.onError((err, c) => {
    if (err instanceof ConflictError) return c.json({ error: err.message, conflict: err.current } satisfies ConflictResponse, 409);
    if (err instanceof PathError || err instanceof ThemeError || err instanceof RepoError || err instanceof PdfError || err instanceof ExportError || err instanceof ConfigFileError) return c.json({ error: err.message }, err.status);
    // A file that is there when the path is checked and gone when it is read (a document deleted or renamed at that moment) is not found, not a fault.
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return c.json({ error: 'Not found' }, 404);
    console.error(err);
    return c.json({ error: 'Internal error' }, 500);
  });

  // ---- Session: the launcher opens /?t=<token>, which sets the cookie. ----
  app.use('/api/*', async (c, next) => {
    noStore(c);
    if (!sameSecret(cookieValue(c.req.header('cookie'), COOKIE), session)) return c.json({ error: 'Not signed in' }, 401);
    await next();
  });

  // ---- API ----
  const repoLookup = {
    find: (id: string) => opts.registry.find(id),
    missing: (id: string) => opts.registry.notCloned.find(m => m.id === id)?.command,
  };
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

  const repoRows = async () => {
    await opts.registry.refresh();
    return Promise.all(opts.registry.repos.map(async (r): Promise<RepoInfo & { git: GitState | null }> => ({
      id: r.id, name: r.name, isGit: r.isGit, tier: r.tier, team: r.team, hasId: r.hasId, git: r.isGit ? await gitFor(r) : null,
    })));
  };
  app.get('/api/repos', async c => c.json(await repoRows()));
  const overview = async (): Promise<RepoOverview> => {
    await opts.registry.refresh();
    return { workspace: (await opts.store.read()).workspace ?? null, notCloned: opts.registry.notCloned, problems: opts.registry.problems };
  };
  app.get('/api/repo-overview', async c => c.json(await overview()));

  // Reads a JSON object from the request body. Used by every route that takes one.
  const jsonBody = async (c: Context, limit: number): Promise<Record<string, unknown>> => {
    if (!(c.req.header('content-type') ?? '').toLowerCase().startsWith('application/json')) throw new PathError('Send JSON');
    const text = await c.req.text();
    if (text.length > limit) throw new PathError('That is too large', 400);
    try { const v = JSON.parse(text); if (v && typeof v === 'object') return v as Record<string, unknown>; } catch { /* below */ }
    throw new PathError('That is not valid JSON');
  };

  // The person's own repo settings. These change only the in-memory list and their own config file.
  const folder = (v: unknown) => {
    if (typeof v !== 'string' || !v.trim() || v.length > 1000 || v.includes('\0')) throw new RepoError('Give a folder path');
    const p = expandHome(v.trim());
    if (!path.isAbsolute(p)) throw new RepoError('Give a full path, such as /home/you/docs or ~/docs');
    return p;
  };
  const keepRoot = (root: string) => opts.store.update(cfg => ({ ...cfg, repos: [...new Set([...(cfg.repos ?? []), root])] }));

  app.post('/api/repos', async c => {
    const b = await jsonBody(c, 10_000);
    const repo = await opts.registry.addSession(folder(b.path));
    if (b.keep === true) { await keepRoot(repo.root); await opts.registry.dropSession(repo.root); }
    return c.json(await repoRows());
  });
  app.post('/api/repos/:id/keep', async c => {
    const repo = repoById(c.req.param('id'));
    if (repo.tier !== 'session') throw new RepoError('Only a temporary repository can be kept', 400);
    await keepRoot(repo.root);
    await opts.registry.dropSession(repo.root);
    return c.json(await repoRows());
  });
  app.delete('/api/repos/:id', async c => {
    const repo = repoById(c.req.param('id'));
    if (!(await opts.registry.dropSession(repo.root))) {
      const cfg = await opts.store.read();
      const keep: string[] = [];
      for (const dir of cfg.repos ?? []) if (await realpath(expandHome(dir)).catch(() => dir) !== repo.root) keep.push(dir);
      if (keep.length === (cfg.repos ?? []).length) throw new RepoError('This repository comes from the folder lore was run in or from your workspace, so it can only be hidden by changing those', 403);
      await opts.store.update(cur => ({ ...cur, repos: keep }));
      await opts.registry.refresh();
    }
    return c.json(await repoRows());
  });
  app.put('/api/workspace', async c => {
    const b = await jsonBody(c, 10_000);
    if (b.path === null || b.path === '') await opts.store.update(cur => ({ ...cur, workspace: undefined }));
    else {
      const dir = folder(b.path);
      if (!(await stat(dir).then(i => i.isDirectory(), () => false))) throw new RepoError(`Not a folder: ${dir}`);
      await opts.store.update(cur => ({ ...cur, workspace: dir }));
    }
    return c.json({ repos: await repoRows(), overview: await overview() });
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
    const base = { repo: repo.id, path: safeRel, fileStatus };
    const encode = (p: string) => p.split('/').map(encodeURIComponent).join('/');

    if (kind === 'html') {
      const html = await readFile(abs, 'utf8');
      const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim() || path.posix.basename(safeRel);
      const body: DocResponse = { ...base, kind, title, rawUrl: `/raw/${rawToken}/${encodeURIComponent(repo.id)}/${encode(safeRel)}` };
      return c.json(body);
    }
    const source = await readFile(abs, 'utf8');
    const result = await renderDocument(kind, source, newContext(repo.id, repo.root, safeRel, repoLookup));
    const body: DocResponse = { ...base, kind, title: result.title, html: result.html, headings: result.headings, blocked: result.blocked };
    return c.json(body);
  });


  // Searches the documents of one repo, or of every open repo when `repo` is left out.
  app.get('/api/search', async c => {
    const q = c.req.query('q') ?? '';
    if (q.length > MAX_QUERY * 2) throw new PathError('That search is too long');
    const id = c.req.query('repo');
    const repos = id ? [repoById(id)] : opts.registry.repos;
    return c.json(await search.search(repos, q));
  });

  // ---- Authoring. These are the only routes that write into a repo; see write.ts. ----
  app.get('/api/source/*', async c => {
    const { repo, rel } = splitPath(c, '/api/source/');
    const s = await readSource(repo.root, rel);
    return c.json({ repo: repo.id, ...s });
  });
  app.put('/api/source/*', async c => {
    const { repo, rel } = splitPath(c, '/api/source/');
    const b = await jsonBody(c, MAX_DOC_BYTES * 2 + 1000);
    const saved = await saveDocument(repo.root, rel, b.source, b.baseHash, b.overwrite === true);
    gitCache.delete(repo.root);
    return c.json(saved);
  });

  // Renders text that is not saved yet, with the same pipeline as viewing, so the preview matches.
  app.post('/api/preview/*', async c => {
    const { repo, rel } = splitPath(c, '/api/preview/');
    const b = await jsonBody(c, MAX_DOC_BYTES * 2 + 1000);
    if (typeof b.source !== 'string' || b.source.length > MAX_DOC_BYTES) throw new PathError('Send the document text');
    const { rel: safeRel } = await resolveSafe(repo.root, rel);
    const kind = editableKind(safeRel);
    const ctx = newContext(repo.id, repo.root, safeRel, repoLookup);
    ctx.sourceLines = true;
    const result = await renderDocument(kind, b.source, ctx);
    const doc: DocResponse = { repo: repo.id, path: safeRel, fileStatus: 'unknown', kind, title: result.title, html: result.html, headings: result.headings, blocked: result.blocked };
    return c.json(doc);
  });

  // One diagram, drawn alone and at once: the editor shows the block the cursor is in while it is being typed. Reads only; nothing is
  // saved, and the drawing is built by the same code as in a document, so it is what the document will show.
  app.post('/api/diagram', async c => {
    const b = await jsonBody(c, 200_000);
    const def = typeof b.lang === 'string' ? diagramForLang(b.lang) : undefined;
    if (!def) throw new PathError('Say which kind of diagram');
    if (typeof b.source !== 'string' || b.source.length > 130_000) throw new PathError('Send the diagram text');
    const block = def.draw(b.source, 0, undefined, false);
    return c.json(block.ok ? { html: toHtml(block.element, { allowDangerousHtml: false }), warnings: block.warnings } : { error: block.error.message, line: block.error.line, warnings: [] });
  });

  // A pasted image is saved next to the document, in its images folder, and never replaces a file.
  app.post('/api/image/*', async c => {
    const { repo, rel } = splitPath(c, '/api/image/');
    const length = Number(c.req.header('content-length') ?? '0');
    if (length > MAX_IMAGE_BYTES) throw new PathError('The image is too large', 400);
    // Read the body only up to the limit: a chunked upload has no Content-Length to check first.
    const chunks: Buffer[] = [];
    let total = 0;
    if (c.req.raw.body) {
      for await (const chunk of c.req.raw.body as unknown as AsyncIterable<Uint8Array>) {
        total += chunk.length;
        if (total > MAX_IMAGE_BYTES) throw new PathError('The image is too large', 400);
        chunks.push(Buffer.from(chunk));
      }
    }
    const bytes = Buffer.concat(chunks);
    let name: string;
    try { name = decodeURIComponent(c.req.header('x-lore-filename') ?? '').slice(0, 200) || 'pasted-image'; }
    catch { throw new PathError('The image file name is not valid'); }
    const saved = await saveImage(repo.root, rel, bytes, name, (await opts.store.read()).imageFolder ?? DEFAULT_IMAGE_FOLDER);
    gitCache.delete(repo.root);
    return c.json(saved);
  });

  // New and renamed documents. Both refuse paths outside what the repo's .lore.yaml shows, since they could not be opened afterwards.
  const inScope = (repo: Repo, input: unknown) => {
    if (!scopeMatcher(repo.scope)(documentSegments(input).join('/'))) throw new PathError('That is outside the paths this repository shows (see .lore.yaml), so it could not be opened');
  };
  app.post('/api/files/:repo', async c => {
    const repo = repoById(c.req.param('repo'));
    const b = await jsonBody(c, 2000);
    inScope(repo, b.path);
    const made = await createDocument(repo.root, b.path);
    gitCache.delete(repo.root);
    return c.json(made);
  });
  // What a rename would do to the links in the repo, so the person can say yes first. Reads only.
  app.post('/api/rename/:repo/links', async c => {
    const repo = repoById(c.req.param('repo'));
    const b = await jsonBody(c, 4000);
    inScope(repo, b.to);
    const from = (await resolveSafe(repo.root, String(b.from))).rel;
    const to = documentSegments(b.to).join('/');
    const plan = await planRelinks(repo, from, to);
    return c.json({ from, to, files: plan.files.map(f => ({ path: f.path, hash: f.hash, count: f.edits.length, edits: f.edits.slice(0, 5) })), skipped: plan.skipped.length });
  });
  app.post('/api/rename/:repo', async c => {
    const repo = repoById(c.req.param('repo'));
    const b = await jsonBody(c, 100_000);
    inScope(repo, b.to);
    const agreed = Array.isArray(b.links) ? b.links.filter((x): x is { path: string; hash: string } => typeof x?.path === 'string' && typeof x?.hash === 'string') : [];
    const moved = await renameDocument(repo.root, b.from, b.to);
    // The links are rewritten only in the documents the person agreed to, after the move, each only if it is still what was listed.
    const links = agreed.length ? await applyRelinks(repo.root, moved.from, moved.path, agreed) : undefined;
    gitCache.delete(repo.root);
    return c.json(links ? { ...moved, links } : moved);
  });

  // Where pasted images go. A personal setting, kept with the theme and repos, never in a docs repo.
  const imageSetting = async () => ({ folder: (await opts.store.read()).imageFolder ?? DEFAULT_IMAGE_FOLDER, default: DEFAULT_IMAGE_FOLDER });
  app.get('/api/settings/images', async c => c.json(await imageSetting()));
  app.put('/api/settings/images', async c => {
    const b = await jsonBody(c, 2000);
    if (b.folder === null || b.folder === '') await opts.store.update(cur => ({ ...cur, imageFolder: undefined }));
    else {
      const folder = parseImageFolder(b.folder);
      if (!folder) throw new PathError('Use a folder name such as images, or start with / to count from the repo root, as in /assets/images');
      await opts.store.update(cur => ({ ...cur, imageFolder: folder }));
    }
    return c.json(await imageSetting());
  });

  // Tells an open page when its document or the repo's git state changed outside the app.
  // Polling stat is cheap and works the same on every platform; git is checked less often.
  app.get('/api/events/*', c => {
    const { repo, rel } = splitPath(c, '/api/events/');
    return streamSSE(c, async stream => {
      let last = '';
      let gitTick = 0;
      let gitSig = '';
      while (!stream.aborted && !stream.closed) {
        let doc: ChangeEvent['doc'] = null;
        try {
          const { abs, rel: safe } = await resolveSafe(repo.root, rel);
          if (docKind(safe)) doc = { hash: hashSource(await readFile(abs, 'utf8')) };   // the same text the editor hashes
        } catch { /* deleted or moved: reported as no document */ }
        if (repo.isGit && gitTick++ % 3 === 0) {
          const g = await gitFor(repo, true);
          gitSig = JSON.stringify([g.commit, g.branch, g.changed]);
        }
        const msg = JSON.stringify({ doc, git: hashSource(gitSig) } satisfies ChangeEvent);
        if (msg !== last) { last = msg; await stream.writeSSE({ data: msg }); }
        await stream.sleep(1000);
      }
    });
  });

  // ---- Follow page for `lore lsp`: shows the editor's unsaved text. Reads only; saving is the editor's job. ----
  if (opts.follow) {
    const hub = opts.follow;
    // Sends the state at once and again after each change. Changes that arrive while a message is being written are folded into the next.
    app.get('/api/follow/events', c => streamSSE(c, async stream => {
      let dirty = true;
      let wake: (() => void) | null = null;
      const off = hub.subscribe(() => { dirty = true; wake?.(); });
      stream.onAbort(() => { wake?.(); });
      let last = '';
      try {
        while (!stream.aborted && !stream.closed) {
          dirty = false;
          const state = hub.state();
          const msg = JSON.stringify(state);
          if (msg !== last) { last = msg; await stream.writeSSE({ data: msg }); }
          if (state.ended) break;
          if (!dirty) {
            // A comment line now and then keeps proxies and the browser from giving up on a quiet stream.
            const timer = await new Promise<NodeJS.Timeout | null>(resolve => { const t = setTimeout(() => resolve(null), 15_000); wake = () => resolve(t); });
            wake = null;
            if (timer) clearTimeout(timer); else await stream.write(': keep-alive\n\n');
          }
        }
      } finally { off(); }
    }));
    app.get('/api/follow/doc', async c => {
      const now = hub.current();
      if (!now) return c.json({ error: 'The editor has no document open' }, 404);
      const { doc, rev } = now;
      if (doc.text.length > MAX_DOC_BYTES) return c.json({ error: 'Document is too large to display' }, 413);
      const repo = repoById(doc.repo);
      const { rel: safeRel } = await resolveSafe(repo.root, doc.path);
      const ctx = newContext(repo.id, repo.root, safeRel, repoLookup);
      ctx.sourceLines = true;
      const result = await renderDocument(doc.kind, doc.text, ctx);
      const body: DocResponse = { repo: repo.id, path: safeRel, fileStatus: 'unknown', kind: doc.kind, title: result.title, html: result.html, headings: result.headings, blocked: result.blocked };
      return c.json({ rev, doc: body });
    });
  }

  // ---- PDF export. Reads the document and its git state; writes nothing: the PDF goes to the browser. ----
  app.post('/api/pdf/*', async c => {
    const { repo, rel } = splitPath(c, '/api/pdf/');
    const result = await exportDocument({ name: repo.name, root: repo.root, hasId: repo.hasId }, rel, { team: opts.pdf ?? { organisation: null, logo: null } });
    // Warnings travel in a header, which has a size limit, so keep what fits.
    const warnings = [...result.warnings];
    const encode = () => encodeURIComponent(JSON.stringify(warnings.map(w => w.slice(0, 240))));
    while (warnings.length > 1 && encode().length > 6000) warnings.pop();
    return new Response(new Uint8Array(result.bytes), { headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${result.filename}"`,
      'X-Lore-Status': result.prov.status,
      'X-Lore-Warnings': encode(),
      'Cache-Control': 'no-store',
    } });
  });

  // ---- Timeline export: one timeline of a document as a standalone HTML page or SVG. Reads only; the file goes to the browser. ----
  for (const diagram of KIND_NAMES) {
    app.post(`/api/${diagram}/*`, async c => {
      const { repo, rel } = splitPath(c, `/api/${diagram}/`);
      const format = c.req.query('format') ?? 'html';
      const scheme = c.req.query('scheme') ?? 'auto';
      if (format !== 'html' && format !== 'svg' && format !== 'png') throw new ExportError('format must be html, svg or png', 400);
      if (scheme !== 'auto' && scheme !== 'light' && scheme !== 'dark') throw new ExportError('scheme must be auto, light or dark', 400);
      const out = await exportTimeline(repo.root, rel, c.req.query('n'), format, scheme, repo.name, c.req.query('key'), diagram, Number(c.req.query('scale') ?? 2));
      return new Response(out.bytes ? new Uint8Array(out.bytes) : out.text, { headers: {
        'Content-Type': out.contentType,
        'Content-Disposition': `attachment; filename="${out.filename}"`,
        'Cache-Control': 'no-store',
      } });
    });
  }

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
      const given = url.searchParams.get('t');
      const link = links.find(l => sameSecret(given, l.secret));
      if (!link) return c.text('This link is not valid. Run `lore` again to get a new one.', 401);
      if (link.used || Date.now() > link.expires) return c.text(`This link ${link.used ? 'has already been used' : 'has expired'}. Run \`lore\` again to get a new one.`, 401);
      link.used = true;
      c.header('Set-Cookie', `${COOKIE}=${session}; Path=/; HttpOnly; SameSite=Strict`);
      c.header('Cache-Control', 'no-store');
      return c.redirect(link.to, 302);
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

  return { app, token, session, newLink: (to: LinkTarget) => newLink(to) };
}

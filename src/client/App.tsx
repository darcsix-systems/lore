import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DocResponse, GitState, ThemeState, TreeNode } from '../shared/api.ts';
import { treeFiles } from '../shared/tree.ts';
import { ApiError, api, exportPdf, exportTimelineFile, parseLocation, viewUrl, watchChanges, type PdfResult, type RepoRow } from './api.ts';
import { DocView } from './DocView.tsx';
import { EditPane, type EditPaneHandle } from './EditPane.tsx';
import { GitChip } from './GitChip.tsx';
import { PathPrompt } from './PathPrompt.tsx';
import { EditIcon, FolderIcon, MenuIcon, PaletteIcon, PdfIcon, RefreshIcon, SearchIcon } from './icons.tsx';
import { RepoPanel } from './RepoPanel.tsx';
import { SearchPanel } from './SearchPanel.tsx';
import { Sidebar } from './Sidebar.tsx';
import { ThemePanel, type Preview } from './ThemePanel.tsx';
import { applyTheme } from './theme.ts';

const firstDoc = (nodes: TreeNode[]): string | undefined => {
  const readme = nodes.find(n => n.type === 'file' && /^(readme|index)\./i.test(n.name));
  if (readme) return readme.path;
  for (const n of nodes) {
    if (n.type === 'file') return n.path;
    const inner = firstDoc(n.children ?? []);
    if (inner) return inner;
  }
};
const ancestors = (p: string) => p.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/'));

export function App() {
  const [repos, setRepos] = useState<RepoRow[]>([]);
  const [loc, setLoc] = useState(() => parseLocation());
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [git, setGit] = useState<GitState | null>(null);
  const [doc, setDoc] = useState<DocResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const [menu, setMenu] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const treeRepo = useRef<string>('');
  const [themeState, setThemeState] = useState<ThemeState | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);   // unsaved edits from the theme panel
  const [themePanel, setThemePanel] = useState(false);
  const [repoPanel, setRepoPanel] = useState(false);
  const [searching, setSearching] = useState(false);
  const [prompt, setPrompt] = useState<null | 'new' | 'rename'>(null);
  const [renamed, setRenamed] = useState<{ path: string; text: string } | null>(null);
  // A document that was just created opens straight in the editor once it has loaded.
  const openInEditor = useRef<{ repo: string; path: string } | null>(null);
  // A search result opened a document and wants a particular heading in view once it has loaded.
  const jump = useRef<{ repo: string; path: string; heading: string } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState<Pick<PdfResult, 'status' | 'warnings' | 'filename'> | null>(null);
  const [themeKey, setThemeKey] = useState('');

  const fail = useCallback((e: unknown) => {
    if (e instanceof ApiError && e.status === 401) setSignedOut(true); else setError((e as Error).message);
  }, []);

  const [editing, setEditing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [diskHash, setDiskHash] = useState<string | null | undefined>(undefined);
  const editRef = useRef<EditPaneHandle>(null);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const navigate = useCallback((url: string, replace = false) => {
    const target = new URL(url, location.href);
    const sameDoc = target.pathname === location.pathname;
    if (!sameDoc && dirtyRef.current && !confirm('You have unsaved changes. Leave without saving them?')) return;
    if (!sameDoc) { setEditing(false); setDirty(false); }
    if (url !== location.pathname + location.search + location.hash) history[replace ? 'replaceState' : 'pushState'](null, '', url);
    setLoc(parseLocation()); setMenu(false); setError(null);
  }, []);
  const onAnchor = useCallback((hash: string) => { history.pushState(null, '', location.pathname + hash); setLoc(parseLocation()); }, []);

  useEffect(() => {
    const pop = () => setLoc(parseLocation());
    addEventListener('popstate', pop);
    return () => removeEventListener('popstate', pop);
  }, []);

  useEffect(() => {
    Promise.all([api.theme(), api.repos()]).then(([theme, rows]) => { setThemeState(theme); setRepos(rows); setReady(true); }).catch(fail);
  }, [fail]);

  // What is on screen: the chosen theme, with any unsaved edits laid over it.
  const shown = useMemo(() => !themeState ? null : preview ? { ...themeState.current, tokens: preview.tokens, customCss: preview.customCss } : themeState.current, [themeState, preview]);
  useEffect(() => { if (shown) applyTheme(shown); }, [shown]);
  useEffect(() => {
    if (!shown) return;
    const key = JSON.stringify([shown.mode, shown.tokens]);
    const timer = setTimeout(() => setThemeKey(key), 250);    // diagrams redraw once editing settles
    return () => clearTimeout(timer);
  }, [shown]);

  const repoId = loc.repo ?? repos[0]?.id;
  const repoInfo = repos.find(r => r.id === repoId);

  const loadTree = useCallback(async (id: string) => {
    const [nodes, state] = await Promise.all([api.tree(id), api.git(id)]);
    setTree(nodes); setGit(state);
    return nodes;
  }, []);

  // Load the tree when the repository changes, and choose a first document if none is chosen.
  useEffect(() => {
    if (!repoId || !ready) return;
    let stale = false;
    loadTree(repoId).then(nodes => {
      if (stale) return;
      if (treeRepo.current !== repoId) {
        treeRepo.current = repoId;
        setOpen(new Set(treeFiles(nodes).length < 40 ? nodes.flatMap(function all(n): string[] { return n.type === 'dir' ? [n.path, ...(n.children ?? []).flatMap(all)] : []; }) : []));
        setFilter('');
      }
      if (!loc.path) { const first = firstDoc(nodes); if (first) navigate(viewUrl(repoId, first), true); }
    }).catch(fail);
    return () => { stale = true; };
    // Runs when the repo changes. `loc.path` and `navigate` are read only to pick a first document, and must not reload the tree.
  }, [repoId, ready]);

  const loadDoc = useCallback(async (id: string, path: string) => {
    try { setDoc(await api.doc(id, path)); setError(null); }
    catch (e) { setDoc(null); fail(e); }
  }, [fail]);

  useEffect(() => { if (repoId && loc.path && ready) void loadDoc(repoId, loc.path); }, [repoId, loc.path, ready, loadDoc]);

  useEffect(() => { if (loc.path) setOpen(o => new Set([...o, ...ancestors(loc.path!)])); }, [loc.path]);
  // Ctrl/Cmd+K opens search from anywhere, including the editor; "/" does too when nothing is being typed into.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || /^(input|textarea|select)$/i.test(el.tagName));
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing && !e.ctrlKey && !e.metaKey && !e.altKey)) {
        e.preventDefault(); setSearching(true);
      }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const goToHeading = useCallback((d: DocResponse) => {
    const want = jump.current;
    if (!want || d.kind === 'html' || d.repo !== want.repo || d.path !== want.path) return;
    jump.current = null;
    const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const w = norm(want.heading);
    const h = d.headings.find(x => norm(x.text) === w) ?? d.headings.find(x => w && (norm(x.text).includes(w) || w.includes(norm(x.text))));
    if (h) onAnchor(`#${h.id}`);
  }, [onAnchor]);
  useEffect(() => { if (doc && !editing) goToHeading(doc); }, [doc, editing, goToHeading]);

  // Warn before closing the tab with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty]);

  useEffect(() => { document.title = doc ? `${doc.title} · Lore` : 'Lore'; }, [doc]);

  const refresh = useCallback(async () => {
    if (!repoId) return;
    try {
      await loadTree(repoId);
      if (loc.path) {
        // Keep the object we have when nothing changed: a new one redraws the page and sends the reader back to the top.
        const next = await api.doc(repoId, loc.path);
        setDoc(prev => prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next);
      }
      setError(null);
    } catch (e) { fail(e); }
  }, [repoId, loc.path, loadTree, fail]);

  // Pick up edits and branch switches made in another window.
  useEffect(() => {
    const onFocus = () => { void refresh(); };
    addEventListener('focus', onFocus);
    return () => removeEventListener('focus', onFocus);
  }, [refresh]);

  // Follow changes made outside the app: another editor, or a branch switch.
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const editingRef = useRef(false);
  editingRef.current = editing;
  useEffect(() => {
    if (!repoId || !ready) return;
    setDiskHash(undefined);
    let first = true, lastDoc: string | null | undefined, lastGit = '';
    return watchChanges(repoId, loc.path, ev => {
      const hash = ev.doc?.hash ?? null;
      const docChanged = !first && hash !== lastDoc, gitChanged = !first && ev.git !== lastGit;
      first = false; lastDoc = hash; lastGit = ev.git;
      setDiskHash(hash);
      if ((docChanged && !editingRef.current) || gitChanged) void refreshRef.current();
    });
  }, [repoId, loc.path, ready]);

  // A note about an export or a rename belongs to the document it was made from.
  useEffect(() => { setExported(null); setRenamed(r => (r && r.path === loc.path ? r : null)); }, [repoId, loc.path]);

  useEffect(() => {
    const want = openInEditor.current;
    if (doc && want && doc.repo === want.repo && doc.path === want.path && doc.kind !== 'html') { openInEditor.current = null; setEditing(true); }
  }, [doc]);

  const makePdf = useCallback(async () => {
    if (!repoId || !loc.path || exporting) return;
    if (editing && dirtyRef.current) {
      if (!confirm('A PDF is made from the saved file. Save your changes first?')) return;
      if (!(await editRef.current?.save())) return;
    }
    setExporting(true); setExported(null); setError(null);
    try {
      const r = await exportPdf(repoId, loc.path);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(r.blob); a.download = r.filename;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      setExported({ status: r.status, warnings: r.warnings, filename: r.filename });
    } catch (e) { fail(e); }
    finally { setExporting(false); }
  }, [repoId, loc.path, exporting, editing, fail]);

  const saveTimeline = useCallback(async (number: number, format: 'html' | 'svg' | 'png', scheme: 'auto' | 'light' | 'dark', key: string, kind: 'timeline' | 'timing' | 'register' | 'memory' | 'block' | 'state' | 'logic') => {
    if (!repoId || !loc.path) return;
    setError(null);
    try {
      const r = await exportTimelineFile(repoId, loc.path, number, format, scheme, key, kind);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(r.blob); a.download = r.filename;
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (e) { fail(e); }
  }, [repoId, loc.path, fail]);

  const toc = useMemo(() => {
    if (!doc || doc.kind === 'html') return [];
    const deep = doc.headings.filter(h => h.level >= 2);
    return deep.length ? deep : doc.headings;
  }, [doc]);

  if (signedOut) return <div className="splash"><h1>Session ended</h1><p>This page needs the link printed by the <code>lore</code> command. Run it again to get a fresh link.</p></div>;
  if (!ready) return <div className="splash"><p>Loading…</p></div>;

  const crumbs = loc.path?.split('/') ?? [];
  return (
    <div className={`app${menu ? ' menu-open' : ''}`}>
      <aside className="sidebar">
        <div className="brand">
          <div className="repo-pick">
            {repos.length > 1
              ? <select value={repoId} onChange={e => navigate(`/view/${encodeURIComponent(e.target.value)}`)} aria-label="Repository">
                  {(['current', 'session', 'user'] as const).map(tier => {
                    const rows = repos.filter(r => r.tier === tier);
                    return rows.length ? <optgroup key={tier} label={{ current: 'This folder', session: 'Temporary', user: 'Yours' }[tier]}>
                      {rows.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </optgroup> : null;
                  })}
                </select>
              : <strong>{repoInfo?.name}</strong>}
            <button className={`icon${repoPanel ? ' on' : ''}`} onClick={() => setRepoPanel(o => !o)} aria-label="Manage repositories" aria-expanded={repoPanel} title="Repositories"><FolderIcon open={false} /></button>
          </div>
        </div>
        {repoId && <Sidebar repo={repoId} tree={tree} current={loc.path} open={open} filter={filter} onFilter={setFilter}
          onToggle={p => setOpen(o => { const n = new Set(o); n.has(p) ? n.delete(p) : n.add(p); return n; })} onNavigate={navigate} onNew={() => setPrompt('new')} />}
      </aside>
      {menu && <div className="scrim" onClick={() => setMenu(false)} />}

      <div className="main">
        <header className="topbar">
          <button className="icon menu-button" onClick={() => setMenu(m => !m)} aria-label="Toggle file list"><MenuIcon /></button>
          <div className="crumbs" title={loc.path}>{crumbs.map((c, i) => <span key={i} className={i === crumbs.length - 1 ? 'last' : ''}>{c}</span>)}</div>
          {doc && doc.fileStatus !== 'clean' && doc.fileStatus !== 'unknown' &&
            <span className="chip warn" title="Uncommitted changes: a PDF exported now would be marked DRAFT">{doc.fileStatus}</span>}
          <GitChip git={git} />
          <button className="icon" onClick={() => setSearching(true)} aria-label="Search documents" title="Search (Ctrl+K)"><SearchIcon /></button>
          {doc && doc.kind !== 'html' && !editing &&
            <button className="chip button" onClick={() => setPrompt('rename')} title="Rename or move this document">Rename</button>}
          {doc && doc.kind !== 'html' && !editing &&
            <button className="chip button" onClick={() => setEditing(true)} title="Edit this document with a live preview"><EditIcon />Edit</button>}
          <button className="chip button pdf-button" onClick={() => void makePdf()} disabled={!doc || exporting || !repoInfo?.isGit}
            title={!repoInfo?.isGit ? 'This folder is not a git repository, so a PDF could not be traced to its source' : 'Make a PDF in the official style. Uncommitted changes mark it DRAFT.'}>
            <PdfIcon />{exporting ? 'Making PDF…' : 'PDF'}
          </button>
          <button className="icon" onClick={() => void refresh()} aria-label="Reload" title="Reload"><RefreshIcon /></button>
          <button className={`icon${themePanel ? ' on' : ''}`} onClick={() => setThemePanel(o => !o)} aria-label="Theme settings" aria-expanded={themePanel} title="Theme"><PaletteIcon /></button>
        </header>

        <div className={`scroll${editing ? ' editing' : ''}`}>
          {error && <div className="notice error" role="alert">{error}</div>}
          {renamed && <div className="notice info" role="status" data-testid="rename-note">{renamed.text}</div>}
          {exported && (
            <div className={`notice ${exported.status === 'draft' ? 'warn' : 'info'}`} role="status" data-testid="pdf-note">
              <strong>{exported.filename}</strong> was made{exported.status === 'draft' ? ' and marked DRAFT, because it uses uncommitted changes.' : '.'}
              {exported.warnings.length > 0 && <ul>{exported.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>}
            </div>
          )}
          {editing && doc && doc.kind !== 'html' && repoId && loc.path && (
            <EditPane ref={editRef} repo={repoId} path={loc.path} kind={doc.kind} diskHash={diskHash} customCss={shown?.customCss ?? ''} themeKey={themeKey}
              onDirty={setDirty} onSaved={() => void refresh()} onNavigate={navigate} onError={fail}
              onClose={() => {
                if (dirtyRef.current && !confirm('Discard your unsaved changes?')) return;
                setEditing(false); setDirty(false); void refresh();
              }} />
          )}
          {doc?.kind === 'html' && (
            <div className="html-frame">
              <div className="notice info">Standalone HTML, shown as authored. Scripts and remote resources are disabled.</div>
              <iframe key={doc.rawUrl} title={doc.title} src={doc.rawUrl} sandbox="" referrerPolicy="no-referrer" />
            </div>
          )}
          {doc && doc.kind !== 'html' && !editing && (
            <div className="page">
              {doc.blocked.length > 0 && <div className="notice info">{doc.blocked.length} remote {doc.blocked.length === 1 ? 'image was' : 'images were'} not loaded.</div>}
              <DocView doc={doc} hash={loc.hash} onNavigate={navigate} onAnchor={onAnchor} onActiveHeading={setActive} customCss={shown?.customCss ?? ''} themeKey={themeKey} onExportTimeline={(n, f, s, k, d) => void saveTimeline(n, f, s, k, d)} />
            </div>
          )}
          {!doc && !error && loc.path && <p className="empty pad">Loading…</p>}
          {!loc.path && !error && tree.length === 0 && <p className="empty pad">No documents found in this repository.</p>}
        </div>
      </div>

      {searching && <SearchPanel repos={repos} repoId={repoId} onOpen={(url, heading) => {
        setSearching(false);
        const here = parseLocation(), target = parseLocation(new URL(url, location.href));
        jump.current = heading && target.repo && target.path ? { repo: target.repo, path: target.path, heading } : null;
        navigate(url);
        // Already on that document: it will not reload, so go to the heading now.
        if (jump.current && here.repo === target.repo && here.path === target.path && doc && doc.kind !== 'html') goToHeading(doc);
      }} onClose={() => setSearching(false)} onError={fail} />}
      {prompt === 'new' && repoId && (
        <PathPrompt title="New document" label="Path in this repository" submit="Create" hint="A Markdown (.md) or AsciiDoc (.adoc) file. Folders in the path are created if they do not exist."
          initial={`${loc.path && loc.path.includes('/') ? loc.path.slice(0, loc.path.lastIndexOf('/') + 1) : ''}untitled.md`} onClose={() => setPrompt(null)}
          onSubmit={async to => {
            const made = await api.createFile(repoId, to);
            openInEditor.current = { repo: repoId, path: made.path };
            setPrompt(null); await loadTree(repoId);
            navigate(viewUrl(repoId, made.path));
          }} />
      )}
      {prompt === 'rename' && repoId && loc.path && (
        <PathPrompt title="Rename or move" label="New path" submit="Rename" hint="Keep the extension. If other documents link to this one, you are asked whether to update those links."
          initial={loc.path} onClose={() => setPrompt(null)}
          review={async to => {
            const plan = await api.renameLinks(repoId, loc.path!, to);
            if (!plan.files.length) return null;
            const self = plan.files.find(f => f.path === loc.path);
            const others = plan.files.filter(f => f !== self);
            const total = plan.files.reduce((n, f) => n + f.count, 0);
            const parts = [others.length ? `${others.reduce((n, f) => n + f.count, 0)} link${others.reduce((n, f) => n + f.count, 0) === 1 ? '' : 's'} to it in ${others.length} other document${others.length === 1 ? '' : 's'}` : '', self ? `${self.count} link${self.count === 1 ? '' : 's'} inside it that would stop working from its new place` : ''].filter(Boolean);
            const go = (links: Array<{ path: string; hash: string }>) => async () => {
              const moved = await api.renameFile(repoId, loc.path!, to, links);
              setPrompt(null); await loadTree(repoId);
              navigate(viewUrl(repoId, moved.path), true);
              const made = moved.links?.updated.length ?? 0, left = moved.links?.skipped.length ?? 0;
              setRenamed({ path: moved.path, text: `Renamed ${moved.from} to ${moved.path}.${links.length ? ` Updated links in ${made} document${made === 1 ? '' : 's'}.` : ' Links were not updated; run lore check to find them.'}${left ? ` ${left} could not be updated (${moved.links!.skipped.map(s => `${s.path}: ${s.reason}`).join('; ')}); run lore check.` : ''}` });
            };
            return {
              summary: `This would change ${total} link${total === 1 ? '' : 's'}: ${parts.join(', and ')}. Nothing is changed until you choose.`,
              items: plan.files.map(f => `${f.path}: ${f.count} link${f.count === 1 ? '' : 's'}${f.edits[0] ? `, such as ${f.edits[0].before} → ${f.edits[0].after}` : ''}`),
              actions: [
                { label: 'Rename and update links', primary: true, run: go(plan.files.map(f => ({ path: f.path, hash: f.hash }))) },
                { label: 'Rename only', run: go([]) },
              ],
            };
          }}
          onSubmit={async to => {
            const moved = await api.renameFile(repoId, loc.path!, to);
            setPrompt(null); await loadTree(repoId);
            navigate(viewUrl(repoId, moved.path), true);
            setRenamed({ path: moved.path, text: `Renamed ${moved.from} to ${moved.path}.` });
          }} />
      )}
      {repoPanel && <RepoPanel repos={repos} onRepos={setRepos} onOpen={id => { navigate(`/view/${encodeURIComponent(id)}`); setRepoPanel(false); }} onClose={() => setRepoPanel(false)} />}
      {themePanel && themeState && <ThemePanel state={themeState} onState={setThemeState} onPreview={setPreview} onClose={() => { setPreview(null); setThemePanel(false); }} />}

      {toc.length > 1 && !editing && (
        <nav className="toc" aria-label="On this page">
          <h2>On this page</h2>
          <ul>{toc.map(h => (
            <li key={h.id} className={`l${h.level}${active === h.id ? ' active' : ''}`}>
              <a href={`#${h.id}`} onClick={e => { e.preventDefault(); onAnchor(`#${h.id}`); }}>{h.text}</a>
            </li>))}
          </ul>
        </nav>
      )}
    </div>
  );
}

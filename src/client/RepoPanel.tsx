import { useEffect, useState } from 'react';
import type { RepoOverview } from '../shared/api.ts';
import { api, type RepoRow } from './api.ts';

interface Props {
  repos: RepoRow[];
  onRepos: (r: RepoRow[]) => void;
  onOpen: (id: string) => void;
  onClose: () => void;
}

const TIER: Record<RepoRow['tier'], string> = { current: 'This folder', session: 'Temporary', user: 'Yours' };

export function RepoPanel({ repos, onRepos, onOpen, onClose }: Props) {
  const [overview, setOverview] = useState<RepoOverview | null>(null);
  const [path, setPath] = useState('');
  const [workspace, setWorkspace] = useState('');
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => { api.repoOverview().then(o => { setOverview(o); setWorkspace(o.workspace ?? ''); }).catch(e => setMessage({ text: (e as Error).message, error: true })); }, []);

  const run = async (job: () => Promise<void>, done?: string) => {
    setBusy(true); setMessage(null);
    try { await job(); if (done) setMessage({ text: done, error: false }); }
    catch (e) { setMessage({ text: (e as Error).message, error: true }); }
    finally { setBusy(false); }
  };
  const reload = async () => setOverview(await api.repoOverview());
  const copy = async (id: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(id); setTimeout(() => setCopied(c => (c === id ? null : c)), 1500); } catch { /* the command is selectable on screen */ }
  };

  return (
    <aside className="theme-panel repo-panel" aria-label="Repositories">
      <header><h2>Repositories</h2><button className="icon" onClick={onClose} aria-label="Close">×</button></header>
      <div className="panel-body">
        <ul className="repo-list">
          {repos.map(r => (
            <li key={r.id}>
              <div className="repo-main">
                <button className="link" onClick={() => onOpen(r.id)}>{r.name}</button>
                <span className={`chip${r.tier === 'session' ? ' dirty' : ''}`} title={r.tier === 'session' ? 'Gone when lore stops' : undefined}>{TIER[r.tier]}</span>
                {r.team && <span className="chip tag" title="Listed in the team config">Team</span>}
                {!r.hasId && <span className="chip warn" title="No .lore.yaml id: the name comes from the folder, which can differ between machines. Links and PDF metadata rely on a stable id.">No id</span>}
              </div>
              <div className="repo-actions">
                {r.tier === 'session' && <button disabled={busy} onClick={() => run(async () => onRepos(await api.keepRepo(r.id)))}>Keep</button>}
                {r.tier !== 'current' && <button disabled={busy} onClick={() => run(async () => onRepos(await api.removeRepo(r.id)))}>{r.tier === 'session' ? 'Close' : 'Forget'}</button>}
              </div>
            </li>
          ))}
        </ul>

        <form className="repo-add" onSubmit={e => { e.preventDefault(); if (path.trim()) void run(async () => { onRepos(await api.addRepo(path.trim(), false)); setPath(''); await reload(); }, 'Opened for this session only.'); }}>
          <label htmlFor="repo-path">Open a folder for now</label>
          <div className="row">
            <input id="repo-path" type="text" spellCheck={false} placeholder="/home/you/docs-checkout or ~/docs" value={path} onChange={e => setPath(e.target.value)} />
            <button type="submit" disabled={busy || !path.trim()}>Open</button>
          </div>
          <small>Temporary repositories disappear when <code>lore</code> stops. Use Keep to remember one.</small>
        </form>

        <form className="repo-add" onSubmit={e => { e.preventDefault(); void run(async () => { const r = await api.setWorkspace(workspace.trim() || null); onRepos(r.repos); setOverview(r.overview); }, workspace.trim() ? 'Workspace saved.' : 'Workspace cleared.'); }}>
          <label htmlFor="repo-workspace">Workspace folder</label>
          <div className="row">
            <input id="repo-workspace" type="text" spellCheck={false} placeholder="/home/you/work/docs" value={workspace} onChange={e => setWorkspace(e.target.value)} />
            <button type="submit" disabled={busy || workspace.trim() === (overview?.workspace ?? '')}>Save</button>
          </div>
          <small>Every git checkout directly inside it appears here, including ones you clone later.</small>
        </form>

        {overview && overview.notCloned.length > 0 && (
          <section className="not-cloned">
            <h3>Not cloned</h3>
            <p className="hint">The team lists these, but they are not on this computer. Run the command in a terminal; this tool never does.</p>
            <ul>
              {overview.notCloned.map(m => (
                <li key={m.id}>
                  <strong>{m.id}</strong>
                  <div className="row"><code>{m.command}</code><button onClick={() => void copy(m.id, m.command)}>{copied === m.id ? 'Copied' : 'Copy'}</button></div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {overview?.problems.map((p, i) => <p key={i} className="notice info">{p}</p>)}
        {message && <p className={message.error ? 'error-text' : 'ok-text'} role={message.error ? 'alert' : 'status'}>{message.text}</p>}
      </div>
    </aside>
  );
}

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { SearchResponse } from '../shared/api.ts';
import { api, viewUrl, type RepoRow } from './api.ts';
import { SearchIcon } from './icons.tsx';

interface Props {
  repos: RepoRow[];
  /** The repo being viewed, offered as a narrower scope. */
  repoId?: string;
  /** `heading` is the section that holds the match, to scroll to once the document is open. */
  onOpen: (url: string, heading?: string) => void;
  onClose: () => void;
  onError: (e: unknown) => void;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Snippets are plain text; matches are marked by splitting the text, never by inserting HTML. */
function Highlight({ text, terms }: { text: string; terms: string[] }) {
  const re = useMemo(() => terms.length ? new RegExp(`(${terms.map(escapeRe).join('|')})`, 'gi') : null, [terms]);
  if (!re) return <>{text}</>;
  return <>{text.split(re).map((part, i) => i % 2 ? <mark key={i}>{part}</mark> : <Fragment key={i}>{part}</Fragment>)}</>;
}

export function SearchPanel({ repos, repoId, onOpen, onClose, onError }: Props) {
  const [q, setQ] = useState('');
  const [scope, setScope] = useState<'all' | 'repo'>(repos.length > 1 ? 'all' : 'repo');
  const [res, setRes] = useState<SearchResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => { input.current?.focus(); }, []);

  useEffect(() => {
    if (!q.trim()) { setRes(null); setBusy(false); return; }
    let stale = false;
    setBusy(true);
    const timer = setTimeout(() => {
      api.search(q, scope === 'repo' ? repoId : undefined)
        .then(r => { if (!stale) { setRes(r); setActive(0); } })
        .catch(e => { if (!stale) onError(e); })
        .finally(() => { if (!stale) setBusy(false); });
    }, 150);
    return () => { stale = true; clearTimeout(timer); };
    // Runs when the query, scope or repo changes. `onError` is only called here, so it is not a trigger.
  }, [q, scope, repoId]);

  useEffect(() => { list.current?.children[active]?.scrollIntoView({ block: 'nearest' }); }, [active]);

  const results = res?.results ?? [];
  const open = (i: number) => { const r = results[i]; if (r) onOpen(viewUrl(r.repo, r.path), r.heading); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(results.length - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(0, a - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); open(active); }
  };
  const showRepo = scope === 'all' && repos.length > 1;

  return (
    <div className="scrim search-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="search-panel" role="dialog" aria-modal="true" aria-label="Search documents" onKeyDown={key}>
        <div className="search-box">
          <SearchIcon />
          <input ref={input} type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search documents" aria-label="Search documents"
            role="combobox" aria-expanded={results.length > 0} aria-controls="search-results" aria-activedescendant={results.length ? `search-hit-${active}` : undefined} />
          {repos.length > 1 && repoId && (
            <div className="seg on-search" role="group" aria-label="Where to search">
              <button className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>All repos</button>
              <button className={scope === 'repo' ? 'on' : ''} onClick={() => setScope('repo')}>This repo</button>
            </div>
          )}
        </div>
        <ul id="search-results" ref={list} className="search-results" role="listbox">
          {results.map((r, i) => (
            <li key={`${r.repo}/${r.path}`} id={`search-hit-${i}`} role="option" aria-selected={i === active} className={i === active ? 'active' : ''}
                onMouseMove={() => setActive(i)} onClick={() => open(i)} data-testid="search-hit">
              <div className="hit-title"><Highlight text={r.title} terms={res!.terms} /></div>
              <div className="hit-path">{showRepo && <strong>{r.repoName}</strong>}{showRepo && ' · '}{r.path}</div>
              {r.heading && <div className="hit-section">in “<Highlight text={r.heading} terms={res!.terms} />”</div>}
              {r.snippet && <div className="hit-snippet"><Highlight text={r.snippet} terms={res!.terms} /></div>}
            </li>
          ))}
        </ul>
        {q.trim() && !busy && res && results.length === 0 && <p className="empty">No documents match “{q.trim()}”.</p>}
        {!q.trim() && <p className="empty">Type to search titles, headings and text. <kbd>↑</kbd> <kbd>↓</kbd> to choose, <kbd>Enter</kbd> to open, <kbd>Esc</kbd> to close.</p>}
      </div>
    </div>
  );
}

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FollowState, RenderedDoc } from '../shared/api.ts';
import { ApiError, api, followDoc, watchFollow } from './api.ts';
import { DocView } from './DocView.tsx';
import { previewTopForLine } from './scrollSync.ts';
import { applyTheme } from './theme.ts';

/**
 * The page `lore lsp` opens: the document the editor is on, with its unsaved text, kept at the editor's cursor line.
 * Renders are asked for one at a time, so typing faster than rendering skips versions instead of queueing them.
 */
export function FollowView() {
  const [state, setState] = useState<FollowState | null>(null);
  const [doc, setDoc] = useState<RenderedDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lost, setLost] = useState(false);
  const [customCss, setCustomCss] = useState('');
  const [themeKey, setThemeKey] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const wanted = useRef(-1);        // the newest revision the server has announced
  const shown = useRef(-1);         // the revision on screen
  const busy = useRef(false);

  useEffect(() => {
    api.theme().then(t => { applyTheme(t.current); setCustomCss(t.current.customCss ?? ''); setThemeKey(JSON.stringify(t.current.tokens)); })
      .catch((e: Error) => setError(e.message));
  }, []);

  const fetchLatest = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      while (wanted.current > shown.current) {
        const target = wanted.current;
        try {
          const r = await followDoc();
          shown.current = Math.max(r.rev, target);
          setDoc(r.doc);
          setError(null);
        } catch (e) {
          shown.current = target;   // don't retry the same text in a loop; the next change asks again
          setError(e instanceof ApiError && e.status === 401 ? 'Session ended. Ask the editor for a new preview.' : (e as Error).message);
        }
      }
    } finally { busy.current = false; }
  }, []);

  useEffect(() => watchFollow(s => {
    setLost(false);
    setState(s);
    if (s.doc) { wanted.current = s.doc.rev; void fetchLatest(); }
  }, () => setLost(true)), [fetchLatest]);

  useEffect(() => { document.title = doc ? `${doc.title} · lore` : 'lore'; }, [doc]);

  // Keeps the cursor line about a third of the way down. Runs after each render and each cursor move, and once more when
  // diagrams that draw late have had a moment to change the height.
  const line = state?.doc?.line ?? 1, lines = state?.doc?.lines ?? 1;
  const follow = useCallback(() => {
    const pane = scroller.current;
    if (!pane) return;
    const root = pane.querySelector<HTMLElement>('.doc-host')?.shadowRoot ?? null;
    const ratio = lines > 1 ? (line - 1) / (lines - 1) : 0;
    pane.scrollTop = Math.max(0, previewTopForLine(root, pane, line, lines, ratio) - pane.clientHeight / 3);
  }, [line, lines]);
  useLayoutEffect(() => {
    follow();
    const t = setTimeout(follow, 300);
    return () => clearTimeout(t);
  }, [doc, follow]);

  const ended = state?.ended ?? false;
  return (
    <div className="follow">
      <div className="follow-bar" data-testid="follow-bar">
        <span className="follow-title">{state?.doc ? `${state.doc.repo} · ${state.doc.path}` : 'Waiting for the editor'}</span>
        <span className={`chip${ended || lost ? ' warn' : ''}`} role="status">{ended ? 'Editor closed' : lost ? 'Reconnecting…' : 'Following the editor'}</span>
      </div>
      {error && <div className="notice error" role="alert">{error}</div>}
      {ended && <div className="notice info">The editor has closed lore. This page will not change any more.</div>}
      <div className="scroll" ref={scroller}>
        {doc && (
          <div className="page">
            {doc.blocked.length > 0 && <div className="notice info">{doc.blocked.length} remote {doc.blocked.length === 1 ? 'image was' : 'images were'} not loaded.</div>}
            <DocView doc={doc} hash="" live onNavigate={url => location.assign(url)} onAnchor={() => undefined} onActiveHeading={() => undefined} customCss={customCss} themeKey={themeKey} />
          </div>
        )}
        {!doc && !error && <p className="empty pad">{state && !state.doc ? 'Open a Markdown or AsciiDoc file in the editor.' : 'Loading…'}</p>}
      </div>
    </div>
  );
}

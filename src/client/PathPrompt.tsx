import { useEffect, useRef, useState } from 'react';

interface Props {
  title: string;
  label: string;
  hint?: string;
  initial: string;
  submit: string;
  /** Throw to show a message and stay open. */
  onSubmit: (value: string) => Promise<void>;
  /** Called before `onSubmit`: when it returns something, that is asked first, with a button for each way to go on. */
  review?: (value: string) => Promise<Review | null>;
  onClose: () => void;
}

export interface Review {
  summary: string;
  items: string[];
  actions: Array<{ label: string; primary?: boolean; run: () => Promise<void> }>;
}

/** Asks for a file path. Used to name a new document and to rename one. */
export function PathPrompt({ title, label, hint, initial, submit, onSubmit, review, onClose }: Props) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<Review | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // Start with the file's own name selected, so typing replaces "untitled" but keeps the folder and the extension.
  useEffect(() => {
    const el = input.current; if (!el) return;
    el.focus();
    const slash = initial.lastIndexOf('/') + 1, dot = initial.lastIndexOf('.');
    el.setSelectionRange(slash, dot > slash ? dot : initial.length);
  }, [initial]);

  const go = async () => {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const ask = review ? await review(value.trim()) : null;
      if (ask) { setAsking(ask); setBusy(false); return; }
      await onSubmit(value.trim());
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };
  const choose = async (run: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await run(); } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  return (
    <div className="scrim search-scrim" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="path-prompt" role="dialog" aria-modal="true" aria-label={title} onSubmit={e => { e.preventDefault(); void go(); }}
            onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}>
        <h2>{title}</h2>
        {asking ? (<>
          <p className="review-summary">{asking.summary}</p>
          <ul className="review-items" data-testid="review-items">{asking.items.map(i => <li key={i}>{i}</li>)}</ul>
          {error && <div className="notice error" role="alert">{error}</div>}
          <div className="actions">
            <button type="button" className="chip button" onClick={onClose}>Cancel</button>
            {asking.actions.map(a => <button key={a.label} type="button" className={`chip button${a.primary ? ' primary' : ''}`} disabled={busy} autoFocus={a.primary} onClick={() => void choose(a.run)}>{a.label}</button>)}
          </div>
        </>) : (<>
        <label htmlFor="path-prompt-input">{label}</label>
        <input id="path-prompt-input" ref={input} value={value} onChange={e => { setValue(e.target.value); setError(null); }} spellCheck={false} autoComplete="off" />
        {hint && <small>{hint}</small>}
        {error && <div className="notice error" role="alert">{error}</div>}
        <div className="actions">
          <button type="button" className="chip button" onClick={onClose}>Cancel</button>
          <button type="submit" className="chip button primary" disabled={busy || !value.trim()}>{submit}</button>
        </div>
        </>)}
      </form>
    </div>
  );
}

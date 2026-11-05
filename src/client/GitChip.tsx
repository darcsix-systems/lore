import { useEffect, useRef, useState } from 'react';
import type { GitState } from '../shared/api.ts';
import { BranchIcon, TagIcon } from './icons.tsx';

const LABEL: Record<string, string> = { M: 'modified', A: 'added', D: 'deleted', R: 'renamed', C: 'copied', '??': 'untracked', U: 'conflict', T: 'type changed' };

export function GitChip({ git }: { git: GitState | null }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  if (!git) return <span className="chip muted">not a git repository</span>;
  const n = git.changed.length;
  return (
    <div className="git" ref={box}>
      <span className="chip" title={git.commit ?? 'No commits yet'}>
        <BranchIcon /> {git.detached ? 'detached' : git.branch}{git.commit && <code>{git.commit.slice(0, 8)}</code>}
      </span>
      {git.tags.map(t => <span key={t} className="chip tag"><TagIcon /> {t}</span>)}
      <button className={`chip button${n ? ' dirty' : ' clean'}`} onClick={() => setOpen(o => !o)} aria-expanded={open} disabled={n === 0}>
        {n === 0 ? 'clean' : `${n}${git.truncated ? '+' : ''} changed`}
      </button>
      {open && (
        <div className="popover" role="dialog" aria-label="Uncommitted changes">
          <p>Uncommitted changes. A PDF of a document with changes is marked DRAFT.</p>
          <ul>{git.changed.map(c => <li key={c.path}><span className={`code c${c.code.replace('?', 'u')}`}>{LABEL[c.code] ?? c.code}</span> {c.path}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

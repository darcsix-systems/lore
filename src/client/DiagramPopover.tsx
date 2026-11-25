import { useEffect, useState } from 'react';
import type { RenderedDoc } from '../shared/api.ts';
import { api } from './api.ts';
import { DocView } from './DocView.tsx';

export interface DiagramText { lang: string; source: string }

const NAMES: Record<string, string> = { timeline: 'Timeline', timing: 'Timing diagram', register: 'Register diagram', regmap: 'Register map', memory: 'Memory map', block: 'Block diagram', state: 'State machine', logic: 'Logic diagram' };

interface Props {
  block: DiagramText;
  customCss: string;
  themeKey: string;
  onClose: () => void;
}

/**
 * The diagram the cursor is in, drawn alone as it is typed, so it can be seen without the preview showing that part of the
 * document. It asks the server to draw just that block, with the code that draws it in the document. A mistake is shown as text
 * under the last good drawing, which stays until the text reads again.
 */
export function DiagramPopover({ block, customCss, themeKey, onClose }: Props) {
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);

  useEffect(() => {
    // An answer for text that has since changed is ignored. The request is not cancelled: a cancelled request is a failed one to the browser's own checks, and these are small.
    let stale = false;
    const timer = setTimeout(() => {
      api.diagram(block.lang, block.source).then(r => {
        if (stale) return;
        if (r.html !== undefined) { setHtml(r.html); setError(null); } else setError(r.error ?? 'This could not be drawn.');
        setWarnings(r.warnings ?? []);
      }, e => { if (!stale) setError((e as Error).message); });
    }, 200);
    return () => { clearTimeout(timer); stale = true; };
  }, [block.lang, block.source]);

  const doc: RenderedDoc | null = html === null ? null : { repo: '', path: '', fileStatus: 'unknown', kind: 'markdown', title: '', html, headings: [], blocked: [] };
  return (
    <aside className="diagram-popover" aria-label={`${NAMES[block.lang] ?? 'Diagram'} preview`} data-testid="diagram-popover">
      <div className="diagram-popover-head">
        <strong>{NAMES[block.lang] ?? 'Diagram'}</strong>
        <span className="grow" />
        <button className="chip button" onClick={onClose} title="Hide this preview (the Diagram preview button brings it back)" aria-label="Hide the diagram preview">×</button>
      </div>
      <div className="diagram-popover-body">
        {doc && <DocView doc={doc} hash="" live onNavigate={() => undefined} onAnchor={() => undefined} onActiveHeading={() => undefined} customCss={customCss} themeKey={themeKey} />}
        {error && <div className="notice error" role="status" data-testid="diagram-popover-error">{error}</div>}
        {!error && warnings.length > 0 && <div className="notice warn" role="status">{warnings.join(' ')}</div>}
      </div>
    </aside>
  );
}

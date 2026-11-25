export type TimelineFormat = 'html' | 'svg' | 'png';
export type TimelineScheme = 'auto' | 'light' | 'dark';
export type DiagramKind = 'timeline' | 'timing' | 'register' | 'memory' | 'block' | 'state' | 'logic';
/** `key` identifies the diagram's text as drawn, so the server can refuse if the file has changed since. */
export type ExportTimeline = (number: number, format: TimelineFormat, scheme: TimelineScheme, key: string, kind: DiagramKind) => void;

const KINDS = [
  { kind: 'timeline', selector: '.timeline[data-timeline]', number: 'timeline', key: 'timelineKey', noun: 'timeline' },
  { kind: 'timing', selector: '.timing[data-timing]', number: 'timing', key: 'timingKey', noun: 'timing diagram' },
  { kind: 'register', selector: '.register[data-register]', number: 'register', key: 'registerKey', noun: 'register diagram' },
  { kind: 'memory', selector: '.memory[data-memory]', number: 'memory', key: 'memoryKey', noun: 'memory map' },
  { kind: 'block', selector: '.graph[data-block]', number: 'block', key: 'blockKey', noun: 'block diagram' },
  { kind: 'logic', selector: '.logic[data-logic]', number: 'logic', key: 'logicKey', noun: 'logic diagram' },
  { kind: 'state', selector: '.graph[data-state]', number: 'state', key: 'stateKey', noun: 'state machine' },
] as const;

const KEY = 'lore.timelineScheme';
const readScheme = (): TimelineScheme => {
  try { const v = localStorage.getItem(KEY); if (v === 'light' || v === 'dark' || v === 'auto') return v; } catch { /* private window */ }
  return 'auto';
};
const rememberScheme = (v: TimelineScheme) => { try { localStorage.setItem(KEY, v); } catch { /* not saved */ } };

/**
 * Adds an export strip to each timeline and timing diagram in the document: HTML and SVG, and which colour scheme the file is
 * made for (a file embedded in another page cannot see that page's theme, so the person says). Built with the
 * DOM API, and it is only in the app: the exported files and PDFs never contain it.
 */
export function addTimelineTools(root: ShadowRoot, run: () => ExportTimeline | undefined) {
  for (const k of KINDS) for (const box of root.querySelectorAll<HTMLElement>(k.selector)) {
    const index = Number(box.dataset[k.number]);
    const key = box.dataset[k.key];
    if (!Number.isInteger(index) || !key) continue;
    const bar = document.createElement('div');
    bar.className = 'timeline-tools';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', `Export this ${k.noun}`);

    const scheme = document.createElement('select');
    scheme.setAttribute('aria-label', 'Colour scheme of the exported file');
    scheme.title = 'A file placed in another page cannot see that page\'s theme. Choose the scheme that suits it, or let it follow the viewer.';
    for (const [value, text] of [['auto', 'Follow viewer'], ['light', 'For light pages'], ['dark', 'For dark pages']] as const) {
      const o = document.createElement('option'); o.value = value; o.textContent = text; scheme.append(o);
    }
    scheme.value = readScheme();
    scheme.addEventListener('change', () => rememberScheme(scheme.value as TimelineScheme));
    bar.append(scheme);

    for (const [format, text, hint] of [['html', 'HTML', 'Save as a web page'], ['svg', 'SVG', 'Save as an image'], ['png', 'PNG', 'Save as a picture']] as const) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = text;
      b.title = format === 'png' ? 'Save as a PNG picture with a transparent background, at twice the size. Uses the PDF engine; for a file to place in a page, SVG is sharper.' : `${hint} that needs nothing else, with a transparent background`;
      b.addEventListener('click', () => run()?.(index + 1, format, scheme.value as TimelineScheme, key, k.kind));
      bar.append(b);
    }
    box.append(bar);
  }
}

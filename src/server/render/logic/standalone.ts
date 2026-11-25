import type { Element } from 'hast';
import { toHtml } from 'hast-util-to-html';
import { LOGIC_CSS, logicCssFor, logicDarkOverrides, logicVars } from '../../../shared/logicCss.ts';
import type { Scheme } from '../../../shared/logicCss.ts';

import { logicDrawing } from './index.ts';

export type { Scheme } from '../../../shared/logicCss.ts';
export type LogicFormat = 'html' | 'svg';

export interface StandaloneOptions { scheme?: Scheme }
export interface StandaloneFile { text: string; title: string; id: string; contentType: string }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * One diagram as a file that needs nothing else: no script, no network, a transparent background.
 * HTML is a page holding the drawing; SVG is the drawing alone, with its style sheet inside. `auto` follows the
 * viewer's light or dark preference; `light` and `dark` are for a host page whose scheme is known.
 */
export function standaloneLogic(source: string, format: LogicFormat, opts: StandaloneOptions = {}): StandaloneFile {
  const { svg, title, id, palette } = logicDrawing(source);
  const scheme = opts.scheme ?? 'auto';
  const kind = 'Logic diagram';

  if (format === 'html') {
    const text = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="generator" content="Lore">
<title>${esc(title || kind)}</title>
<style>html,body{margin:0;padding:0;background:transparent}
${LOGIC_CSS}
${logicVars(palette, scheme)}
body .logic{margin:0}</style></head>
<body><div class="logic">${toHtml(svg)}</div></body></html>
`;
    return { text, title, id, contentType: 'text/html; charset=utf-8' };
  }

  // The same drawing as an SVG document. It may be opened outside a browser, so its style sheet has no custom properties:
  // colours are written out. `auto` is the light colours, with under a media query only the rules that differ for dark.
  const css = scheme === 'auto' ? `${logicCssFor(palette, 'light')}\n@media (prefers-color-scheme:dark){\n${logicDarkOverrides(palette)}\n}` : logicCssFor(palette, scheme);
  const style: Element = { type: 'element', tagName: 'style', properties: {}, children: [{ type: 'text', value: css }] };
  const group: Element = { type: 'element', tagName: 'g', properties: { className: ['logic'] }, children: svg.children };
  const root: Element = { ...svg, children: [style, group] };
  const xml = toHtml(root, { space: 'svg' }).replaceAll(']]>', ']]&#x3E;');
  return { text: `<?xml version="1.0" encoding="UTF-8"?>\n${xml}\n`, title, id, contentType: 'image/svg+xml; charset=utf-8' };
}

/** A safe file name for a diagram: letters, digits and hyphens. */
export const logicFileName = (fallback: string) => (base: string, label: string, format: string): string => {
  const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return `${[clean(base), clean(label)].filter(Boolean).join('-') || fallback}.${format}`;
};

import type { Element } from 'hast';
import { toHtml } from 'hast-util-to-html';
import { TIMING_CSS, timingCssFor, timingDarkOverrides, timingVars } from '../../../shared/timingCss.ts';
import type { Scheme } from '../../../shared/timingCss.ts';
import { timingDrawing } from './index.ts';

export type { Scheme } from '../../../shared/timingCss.ts';
export type TimingFormat = 'html' | 'svg';

export interface StandaloneOptions { scheme?: Scheme }
export interface StandaloneFile { text: string; title: string; id: string; contentType: string }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * One timing diagram as a file that needs nothing else: no script, no network, a transparent background.
 * HTML is a page holding the drawing; SVG is the drawing alone, with its style sheet inside. `auto` follows the
 * viewer's light or dark preference; `light` and `dark` are for a host page whose scheme is known.
 */
export function standaloneTiming(source: string, format: TimingFormat, opts: StandaloneOptions = {}): StandaloneFile {
  const { svg, title, id, palette } = timingDrawing(source);
  const scheme = opts.scheme ?? 'auto';

  if (format === 'html') {
    const text = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="generator" content="Lore">
<title>${esc(title || 'Timing diagram')}</title>
<style>html,body{margin:0;padding:0;background:transparent}
${TIMING_CSS}
${timingVars(palette, scheme)}
body .timing{margin:0}</style></head>
<body><div class="timing">${toHtml(svg)}</div></body></html>
`;
    return { text, title, id, contentType: 'text/html; charset=utf-8' };
  }

  // The same drawing as an SVG document. It may be opened outside a browser, so its style sheet has no custom properties:
  // colours are written out. `auto` is the light colours, with under a media query only the rules that differ for dark.
  const css = scheme === 'auto' ? `${timingCssFor(palette, 'light')}\n@media (prefers-color-scheme:dark){\n${timingDarkOverrides(palette)}\n}` : timingCssFor(palette, scheme);
  const style: Element = { type: 'element', tagName: 'style', properties: {}, children: [{ type: 'text', value: css }] };
  const group: Element = { type: 'element', tagName: 'g', properties: { className: ['timing'] }, children: svg.children };
  const root: Element = { ...svg, children: [style, group] };
  const xml = toHtml(root, { space: 'svg' }).replaceAll(']]>', ']]&#x3E;');
  return { text: `<?xml version="1.0" encoding="UTF-8"?>\n${xml}\n`, title, id, contentType: 'image/svg+xml; charset=utf-8' };
}

/** A safe file name for a diagram: letters, digits and hyphens. */
export function timingFileName(base: string, label: string, format: TimingFormat): string {
  const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return `${[clean(base), clean(label)].filter(Boolean).join('-') || 'timing'}.${format}`;
}

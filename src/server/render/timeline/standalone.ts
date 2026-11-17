import type { Element } from 'hast';
import { toHtml } from 'hast-util-to-html';
import { TIMELINE_CSS, timelineCssFor, timelineDarkOverrides, timelineVars } from '../../../shared/timelineCss.ts';
import type { Scheme } from '../../../shared/timelineCss.ts';
import { todayDay } from '../../../shared/timeline/dates.ts';
import { timelineDrawing } from './index.ts';

export type { Scheme } from '../../../shared/timelineCss.ts';
export type TimelineFormat = 'html' | 'svg';

export interface StandaloneOptions { scheme?: Scheme; now?: number }
export interface StandaloneFile { text: string; title: string; id: string; contentType: string }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * One timeline as a file that needs nothing else: no script, no network, a transparent background.
 *
 * HTML is a page holding the drawing, for hosting or embedding in a frame. SVG is the drawing alone, with its
 * style sheet inside, for an image slot. `scheme: 'auto'` follows the viewer's light or dark preference; a host
 * page's own scheme cannot be seen from inside a frame or an image, so `light` or `dark` fixes it.
 */
export function standaloneTimeline(source: string, format: TimelineFormat, opts: StandaloneOptions = {}): StandaloneFile {
  const { svg, title, id } = timelineDrawing(source, opts.now ?? todayDay());
  const scheme = opts.scheme ?? 'auto';

  if (format === 'html') {
    const text = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="generator" content="Lore">
<title>${esc(title || 'Timeline')}</title>
<style>html,body{margin:0;padding:0;background:transparent}
${TIMELINE_CSS}
${timelineVars(scheme)}
body .timeline{margin:0}</style></head>
<body><div class="timeline">${toHtml(svg)}</div></body></html>
`;
    return { text, title, id, contentType: 'text/html; charset=utf-8' };
  }

  // The same drawing as an SVG document: the rules that read `.timeline` find a group that wraps everything.
  // It may be opened outside a browser, so its style sheet has no custom properties: colours are written out.
  // `auto` is the light colours, and under a media query only the rules that differ for dark, which only a browser applies.
  const css = scheme === 'auto' ? `${timelineCssFor('light')}\n@media (prefers-color-scheme:dark){\n${timelineDarkOverrides()}\n}` : timelineCssFor(scheme);
  const style: Element = { type: 'element', tagName: 'style', properties: {}, children: [{ type: 'text', value: css }] };
  const group: Element = { type: 'element', tagName: 'g', properties: { className: ['timeline'] }, children: svg.children };
  const root: Element = { ...svg, children: [style, group] };
  // `]]>` may not appear in XML text, though HTML allows it; everything else the serialiser escapes is safe in both.
  const xml = toHtml(root, { space: 'svg' }).replaceAll(']]>', ']]&#x3E;');
  return { text: `<?xml version="1.0" encoding="UTF-8"?>\n${xml}\n`, title, id, contentType: 'image/svg+xml; charset=utf-8' };
}

/** A safe file name for a timeline: letters, digits and hyphens. */
export function timelineFileName(base: string, label: string, format: TimelineFormat): string {
  const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  return `${[clean(base), clean(label)].filter(Boolean).join('-') || 'timeline'}.${format}`;
}

/**
 * Styles for timeline diagrams, shared by the app, the PDF page and standalone exports.
 * The rules read only `--tl-*` variables for the things that must follow the surroundings (text, grid lines, accent).
 * Each place that shows a timeline defines those variables itself. The phase palette is fixed: mid-tone colours
 * that stay legible on a dark or a light page, because the background is always transparent.
 */

/**
 * [fill, text on the fill], as plain sRGB hex so that every renderer agrees, including the ones that read an SVG
 * file outside a browser. They were chosen in OKLCH (L 0.52 to 0.76) and converted.
 */
export const TIMELINE_PALETTE: ReadonlyArray<readonly [string, string]> = [
  ['#5862e1', '#fff'],      // indigo   oklch(0.56 0.19 275)
  ['#009494', '#fff'],      // teal     oklch(0.60 0.11 195)
  ['#e5a323', '#2e1a01'],   // amber    oklch(0.76 0.15 78), dark text
  ['#d63053', '#fff'],      // rose     oklch(0.58 0.20 15)
  ['#2e9e52', '#fff'],      // green    oklch(0.62 0.15 150)
  ['#9548cc', '#fff'],      // violet   oklch(0.56 0.20 308)
  ['#0091ce', '#fff'],      // sky      oklch(0.62 0.14 235)
  ['#5e6a7a', '#fff'],      // slate    oklch(0.52 0.03 255)
];

const palette = TIMELINE_PALETTE.map(([fill, on], i) =>
  `.timeline .tl-seg.tl-c${i}{fill:${fill}}.timeline .tl-tint.tl-c${i}{fill:${fill};fill-opacity:.32}` +
  `.timeline .tl-seg-text.tl-c${i}{fill:${on}}.timeline .tl-ms.tl-ms-c${i}{fill:${fill}}`).join('\n');

export const TIMELINE_CSS = `
.timeline{margin:1.2em 0;font-family:var(--tl-font,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif);background:transparent}
.timeline svg.tl{display:block;width:100%;height:auto;overflow:visible;background:transparent}
.timeline .tl-title{font-size:16px;font-weight:650;fill:var(--tl-text)}
.timeline .tl-row-label{font-size:13px;font-weight:500;fill:var(--tl-text)}
.timeline .tl-tier-text{font-size:11px;fill:var(--tl-muted);text-anchor:middle}
.timeline .tl-tier-text.tl-major{fill:var(--tl-text);font-weight:600}
.timeline .tl-tier-sep,.timeline .tl-axis,.timeline .tl-grid{stroke:var(--tl-grid);stroke-width:1;shape-rendering:crispEdges}
.timeline .tl-tier-sep,.timeline .tl-axis{stroke-opacity:var(--tl-grid-a,1)}
.timeline .tl-grid{stroke-opacity:var(--tl-grid-row-a,.55)}
.timeline .tl-grid.tl-grid-major{stroke-opacity:var(--tl-grid-a,1)}
.timeline .tl-track{stroke:var(--tl-grid);stroke-opacity:var(--tl-grid-a,1);stroke-width:2;stroke-linecap:round}
.timeline .tl-seg{stroke:none}
.timeline .tl-sep{stroke:#fff;stroke-opacity:.4;stroke-width:1.5}
.timeline .tl-seg-text{font-size:11.5px;font-weight:600;text-anchor:middle;pointer-events:none}
${palette}
.timeline .tl-hatch-line{stroke:#fff;stroke-opacity:.8;stroke-width:1.6}
.timeline .tl-hatch{pointer-events:all}
.timeline .tl-swatch-tint{fill:var(--tl-muted);fill-opacity:.35}
.timeline .tl-ms{fill:#fff;stroke:#0f172a;stroke-opacity:.8;stroke-width:1.25;stroke-linejoin:round}
.timeline .tl-pole-halo{stroke:#0f172a;stroke-opacity:.8;stroke-width:4.2;stroke-linecap:round}
.timeline .tl-pole{stroke:#fff;stroke-width:1.8;stroke-linecap:round}
.timeline .tl-wh-halo{fill:none;stroke:#0f172a;stroke-opacity:.75;stroke-width:4.2;stroke-linecap:round}
.timeline .tl-wh{fill:none;stroke:#fff;stroke-width:1.8;stroke-linecap:round}
.timeline .tl-ms-label{font-size:11.5px;font-weight:500;fill:var(--tl-text)}
.timeline .tl-leader{stroke:var(--tl-muted);stroke-width:1;stroke-opacity:.7}
.timeline .tl-today{stroke:var(--tl-accent);stroke-width:1.5;stroke-dasharray:4 3}
.timeline .tl-today-label{font-size:11px;font-weight:600;fill:var(--tl-accent);text-anchor:middle}
.timeline .tl-legend-text{font-size:11.5px;fill:var(--tl-muted)}
.timeline .tl-phase:hover .tl-seg,.timeline .tl-milestone:hover .tl-ms{filter:brightness(1.12)}
`.trim();

export type Scheme = 'auto' | 'light' | 'dark';
// Colours are solid with the opacity apart: `rgba()` in a stroke is not read by every SVG renderer.
const LIGHT = '--tl-text:#1e293b;--tl-muted:#64748b;--tl-grid:#64748b;--tl-grid-a:.35;--tl-grid-row-a:.2;--tl-accent:#dc2626';
const DARK = '--tl-text:#e2e8f0;--tl-muted:#94a3b8;--tl-grid:#94a3b8;--tl-grid-a:.35;--tl-grid-row-a:.2;--tl-accent:#f87171';

/**
 * Variables for a page with no theme of its own (a standalone export). `auto` follows the viewer's colour scheme;
 * `light` and `dark` are for a host page whose scheme is known, since an embedded page cannot see it.
 */
export const timelineVars = (scheme: Scheme) =>
  scheme === 'light' ? `.timeline{${LIGHT}}` : scheme === 'dark' ? `.timeline{${DARK}}` : `.timeline{${LIGHT}}\n@media (prefers-color-scheme:dark){.timeline{${DARK}}}`;

const varsOf = (list: string) => new Map(list.split(';').map(d => d.split(':') as [string, string]));

/**
 * Replaces every `var(--name)` and `var(--name,fallback)` in `css` with the value in `values`, or the fallback where there is
 * none. The fallback may itself contain parentheses. A variable with neither is a mistake in the style sheet, so it throws
 * instead of leaving an empty declaration that renderers would skip without a word.
 */
export function resolveCssVars(css: string, values: ReadonlyMap<string, string>): string {
  let out = '', at = 0;
  for (;;) {
    const start = css.indexOf('var(', at);
    if (start < 0) return out + css.slice(at);
    let depth = 1, end = start + 4, comma = -1;
    while (end < css.length && depth > 0) {
      const c = css[end]!;
      if (c === '(') depth++;
      else if (c === ')') depth--;
      else if (c === ',' && depth === 1 && comma < 0) comma = end;
      end++;
    }
    if (depth !== 0) throw new Error(`Unclosed var( in the timeline style sheet near: ${css.slice(start, start + 40)}`);
    const name = css.slice(start + 4, comma < 0 ? end - 1 : comma).trim();
    const fallback = comma < 0 ? undefined : css.slice(comma + 1, end - 1);
    const value = values.get(name) ?? fallback;
    if (value === undefined) throw new Error(`The timeline style sheet uses ${name}, which has no value and no fallback.`);
    out += css.slice(at, start) + value;
    at = end;
  }
}

/**
 * The style sheet with every `var(--tl-*)` replaced by its value for one scheme. An SVG file read by something other
 * than a browser (a vector editor, a converter, a wiki) does not know custom properties, so the file carries none.
 */
export function timelineCssFor(scheme: 'light' | 'dark'): string {
  return resolveCssVars(TIMELINE_CSS, varsOf(scheme === 'light' ? LIGHT : DARK));
}

/** Only the rules whose text differs between the schemes: what a `prefers-color-scheme: dark` block has to say. */
export function timelineDarkOverrides(): string {
  const light = new Set(timelineCssFor('light').split('\n'));
  return timelineCssFor('dark').split('\n').filter(rule => !light.has(rule)).join('\n');
}

/** Fixed light variables, for print. */
export const TIMELINE_PRINT_VARS = `.timeline{--tl-text:#1e293b;--tl-muted:#5d6878;--tl-grid:#64748b;--tl-grid-a:.4;--tl-grid-row-a:.22;--tl-accent:#dc2626;--tl-font:Inter,sans-serif}`;

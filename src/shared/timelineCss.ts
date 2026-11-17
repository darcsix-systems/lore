/**
 * Styles for timeline diagrams, shared by the app, the PDF page and standalone exports.
 * The rules read only `--tl-*` variables for the things that must follow the surroundings (text, grid lines, accent).
 * Each place that shows a timeline defines those variables itself. The phase palette is fixed: mid-tone colours
 * that stay legible on a dark or a light page, because the background is always transparent.
 */

/** [fill, text on the fill]. */
export const TIMELINE_PALETTE: ReadonlyArray<readonly [string, string]> = [
  ['oklch(0.56 0.19 275)', '#fff'],   // indigo
  ['oklch(0.60 0.11 195)', '#fff'],   // teal
  ['oklch(0.76 0.15 78)', 'oklch(0.24 0.05 70)'],   // amber
  ['oklch(0.58 0.20 15)', '#fff'],    // rose
  ['oklch(0.62 0.15 150)', '#fff'],   // green
  ['oklch(0.56 0.20 308)', '#fff'],   // violet
  ['oklch(0.62 0.14 235)', '#fff'],   // sky
  ['oklch(0.52 0.03 255)', '#fff'],   // slate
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
.timeline .tl-tier-sep,.timeline .tl-grid{stroke:var(--tl-grid);stroke-width:1;shape-rendering:crispEdges}
.timeline .tl-grid{stroke-opacity:.55}
.timeline .tl-grid-major{stroke-opacity:1}
.timeline .tl-axis{stroke:var(--tl-grid);stroke-width:1;shape-rendering:crispEdges}
.timeline .tl-track{stroke:var(--tl-grid);stroke-width:2;stroke-linecap:round}
.timeline .tl-seg{stroke:none}
.timeline .tl-sep{stroke:rgba(255,255,255,.4);stroke-width:1.5}
.timeline .tl-seg-text{font-size:11.5px;font-weight:600;text-anchor:middle;pointer-events:none}
${palette}
.timeline .tl-hatch-line{stroke:#fff;stroke-opacity:.8;stroke-width:1.6}
.timeline .tl-hatch{pointer-events:all}
.timeline .tl-swatch-tint{fill:var(--tl-muted);fill-opacity:.35}
.timeline .tl-ms{fill:#fff;stroke:rgba(15,23,42,.8);stroke-width:1.25;stroke-linejoin:round}
.timeline .tl-pole-halo{stroke:rgba(15,23,42,.8);stroke-width:4.2;stroke-linecap:round}
.timeline .tl-pole{stroke:#fff;stroke-width:1.8;stroke-linecap:round}
.timeline .tl-wh-halo{fill:none;stroke:rgba(15,23,42,.75);stroke-width:4.2;stroke-linecap:round}
.timeline .tl-wh{fill:none;stroke:#fff;stroke-width:1.8;stroke-linecap:round}
.timeline .tl-ms-label{font-size:11.5px;font-weight:500;fill:var(--tl-text)}
.timeline .tl-leader{stroke:var(--tl-muted);stroke-width:1;stroke-opacity:.7}
.timeline .tl-today{stroke:var(--tl-accent);stroke-width:1.5;stroke-dasharray:4 3}
.timeline .tl-today-label{font-size:11px;font-weight:600;fill:var(--tl-accent);text-anchor:middle}
.timeline .tl-legend-text{font-size:11.5px;fill:var(--tl-muted)}
.timeline .tl-phase:hover .tl-seg,.timeline .tl-milestone:hover .tl-ms{filter:brightness(1.12)}
`.trim();

export type Scheme = 'auto' | 'light' | 'dark';
const LIGHT = '--tl-text:#1e293b;--tl-muted:#64748b;--tl-grid:rgba(100,116,139,.35);--tl-accent:#dc2626';
const DARK = '--tl-text:#e2e8f0;--tl-muted:#94a3b8;--tl-grid:rgba(148,163,184,.35);--tl-accent:#f87171';

/**
 * Variables for a page with no theme of its own (a standalone export). `auto` follows the viewer's colour scheme;
 * `light` and `dark` are for a host page whose scheme is known, since an embedded page cannot see it.
 */
export const timelineVars = (scheme: Scheme) =>
  scheme === 'light' ? `.timeline{${LIGHT}}` : scheme === 'dark' ? `.timeline{${DARK}}` : `.timeline{${LIGHT}}\n@media (prefers-color-scheme:dark){.timeline{${DARK}}}`;

/** Fixed light variables, for print. */
export const TIMELINE_PRINT_VARS = `.timeline{--tl-text:#1e293b;--tl-muted:#5d6878;--tl-grid:rgba(100,116,139,.4);--tl-accent:#dc2626;--tl-font:Inter,sans-serif}`;

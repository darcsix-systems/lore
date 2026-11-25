/**
 * Styles for block diagrams and state machines, shared by the app, the PDF page and standalone exports. Like register diagrams,
 * each box is a group whose CSS `color` is its colour and everything in it draws in `currentColor`. The rules read `--tm-text` and
 * `--tm-muted` for the surroundings and `--tm-c0` to `--tm-c7` for the palette: the same variables as timing diagrams (see timingCss.ts).
 */
import { PALETTE_SIZE } from './timing/vocab.ts';
import type { PaletteName } from './timing/vocab.ts';
import { TM_DARK, TM_LIGHT, paletteVars, timingVars } from './timingCss.ts';
import type { Scheme } from './timingCss.ts';
import { resolveCssVars } from './timelineCss.ts';

const colors = Array.from({ length: PALETTE_SIZE }, (_, i) => `.graph .tm-c${i}{color:var(--tm-c${i})}`).join('\n');

export const GRAPH_CSS = `
.graph{margin:1.2em 0;font-family:var(--tm-font,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif);background:transparent}
.graph svg.gr{display:block;width:100%;height:auto;overflow:visible;background:transparent}
.graph .gr-title{font-size:1.3em;font-weight:650;fill:var(--tm-text)}
.graph .gr-node{color:var(--tm-text)}
.graph .gr-frame{color:var(--tm-muted)}
.graph .gr-edge{color:var(--tm-muted)}
${colors}
.graph .gr-box{fill:none;stroke:currentColor;stroke-linejoin:round}
.graph .gr-tint{fill:currentColor;fill-opacity:.14;stroke:none}
.graph .gr-solid{fill:currentColor;fill-opacity:.5;stroke:none}
.graph .gr-frame-box{fill:none;stroke:currentColor;stroke-dasharray:6 4;stroke-opacity:.8}
.graph .gr-frame-name{font-size:.95em;fill:var(--tm-muted)}
.graph .gr-name{fill:var(--tm-text);text-anchor:middle}
.graph .gr-note{font-size:.88em;fill:var(--tm-muted);text-anchor:middle}
.graph .gr-line{fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round}
.graph .gr-dashed{stroke-dasharray:6 4}
.graph .gr-head{fill:currentColor;stroke:none}
.graph .gr-edge-label{font-size:.92em;fill:var(--tm-text);text-anchor:middle}
.graph .gr-mark .gr-dot{fill:var(--tm-text)}
.graph .gr-mark .gr-ring{fill:none;stroke:var(--tm-text)}
`.trim();

/** Variables for a page with no theme of its own (a standalone export). */
export const graphVars = timingVars;
export type { Scheme };

const varsOf = (list: string) => new Map(list.split(';').map(d => d.split(':') as [string, string]));

/** The style sheet with every `var(--tm-*)` replaced by its value, for files read by something other than a browser. */
export function graphCssFor(palette: PaletteName, scheme: 'light' | 'dark'): string {
  return resolveCssVars(GRAPH_CSS, varsOf(`${scheme === 'light' ? TM_LIGHT : TM_DARK};${paletteVars(palette, scheme)}`));
}

/** Only the rules whose text differs between the schemes: what a `prefers-color-scheme: dark` block has to say. */
export function graphDarkOverrides(palette: PaletteName): string {
  const light = new Set(graphCssFor(palette, 'light').split('\n'));
  return graphCssFor(palette, 'dark').split('\n').filter(rule => !light.has(rule)).join('\n');
}

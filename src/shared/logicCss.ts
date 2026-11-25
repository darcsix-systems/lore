/**
 * Styles for logic diagrams, shared by the app, the PDF page and standalone exports. Like register diagrams, each part is a group
 * whose CSS `color` is its colour and everything in it draws in `currentColor`. The rules read `--tm-text` and `--tm-muted` for
 * the surroundings and `--tm-c0` to `--tm-c7` for the palette: the same variables as timing diagrams (see timingCss.ts).
 */
import { PALETTE_SIZE } from './timing/vocab.ts';
import type { PaletteName } from './timing/vocab.ts';
import { TM_DARK, TM_LIGHT, paletteVars, timingVars } from './timingCss.ts';
import type { Scheme } from './timingCss.ts';
import { resolveCssVars } from './timelineCss.ts';

const colors = Array.from({ length: PALETTE_SIZE }, (_, i) => `.logic .tm-c${i}{color:var(--tm-c${i})}`).join('\n');

export const LOGIC_CSS = `
.logic{margin:1.2em 0;font-family:var(--tm-font,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif);background:transparent}
.logic svg.lg{display:block;width:100%;height:auto;overflow:visible;background:transparent}
.logic .lg-title-text{font-size:1.3em;font-weight:650;fill:var(--tm-text)}
.logic .lg-part{color:var(--tm-text)}
.logic .lg-net{color:var(--tm-muted)}
.logic .lg-frame{color:var(--tm-muted)}
${colors}
.logic .lg-body{fill:none;stroke:currentColor;stroke-linejoin:round;stroke-linecap:round}
.logic .lg-tint{fill:currentColor;fill-opacity:.14;stroke:none}
.logic .lg-detail{fill:none;stroke:currentColor;stroke-linejoin:round;stroke-linecap:round}
.logic .lg-bubble{fill:none;stroke:currentColor}
.logic .lg-port{fill:none}
.logic .lg-wire{fill:none;stroke:currentColor;stroke-linejoin:round;stroke-linecap:round}
.logic .lg-slash{fill:none;stroke:var(--tm-muted);stroke-linecap:round}
.logic .lg-dot{fill:var(--tm-muted)}
.logic .lg-frame-box{fill:none;stroke:currentColor;stroke-dasharray:6 4;stroke-opacity:.8}
.logic .lg-frame-name{font-size:.95em;fill:var(--tm-muted)}
.logic .lg-title{fill:var(--tm-text);font-weight:600}
.logic .lg-name{fill:var(--tm-text);text-anchor:middle}
.logic .lg-kind{fill:var(--tm-muted);text-anchor:middle;font-size:.85em}
.logic .lg-pin{fill:var(--tm-muted)}
.logic .lg-note{fill:var(--tm-muted);text-anchor:middle}
.logic .lg-label{fill:var(--tm-text);text-anchor:middle}
.logic .lg-width{fill:var(--tm-muted)}
`.trim();

/** Variables for a page with no theme of its own (a standalone export). */
export const logicVars = timingVars;
export type { Scheme };

const varsOf = (list: string) => new Map(list.split(';').map(d => d.split(':') as [string, string]));

/** The style sheet with every `var(--tm-*)` replaced by its value, for files read by something other than a browser. */
export function logicCssFor(palette: PaletteName, scheme: 'light' | 'dark'): string {
  return resolveCssVars(LOGIC_CSS, varsOf(`${scheme === 'light' ? TM_LIGHT : TM_DARK};${paletteVars(palette, scheme)}`));
}

/** Only the rules whose text differs between the schemes: what a `prefers-color-scheme: dark` block has to say. */
export function logicDarkOverrides(palette: PaletteName): string {
  const light = new Set(logicCssFor(palette, 'light').split('\n'));
  return logicCssFor(palette, 'dark').split('\n').filter(rule => !light.has(rule)).join('\n');
}

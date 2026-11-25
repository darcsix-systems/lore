/**
 * Styles for memory maps, shared by the app, the PDF page and standalone exports. Like register diagrams, each region is a group
 * whose CSS `color` is its colour and everything in it draws in `currentColor`. The rules read `--tm-text` and `--tm-muted` for
 * the surroundings and `--tm-c0` to `--tm-c7` for the palette: the same variables as timing diagrams (see timingCss.ts).
 */
import { PALETTE_SIZE } from './timing/vocab.ts';
import type { PaletteName } from './timing/vocab.ts';
import { TM_DARK, TM_LIGHT, paletteVars, timingVars } from './timingCss.ts';
import type { Scheme } from './timingCss.ts';
import { resolveCssVars } from './timelineCss.ts';

const colors = Array.from({ length: PALETTE_SIZE }, (_, i) => `.memory .tm-c${i}{color:var(--tm-c${i})}`).join('\n');

export const MEMORY_CSS = `
.memory{margin:1.2em 0;font-family:var(--tm-font,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif);background:transparent}
.memory svg.mm{display:block;width:100%;height:auto;overflow:visible;background:transparent}
.memory .mm-title{font-size:1.3em;font-weight:650;fill:var(--tm-text)}
.memory .mm-region{color:var(--tm-text)}
${colors}
.memory .mm-box{fill:none;stroke:currentColor;stroke-linejoin:round}
.memory .mm-tint{fill:currentColor;fill-opacity:.14;stroke:none}
.memory .mm-solid{fill:currentColor;fill-opacity:.5;stroke:none}
.memory .mm-gap-box{fill:none;stroke:var(--tm-muted);stroke-dasharray:4 3;stroke-opacity:.7}
.memory .mm-hatch{fill:none;stroke:var(--tm-muted);stroke-opacity:.35;stroke-width:1}
.memory .mm-name{fill:var(--tm-text)}
.memory .mm-size,.memory .mm-attr,.memory .mm-gap-text{font-size:.88em;fill:var(--tm-muted)}
.memory .mm-size{text-anchor:end}
.memory .mm-gap-text{text-anchor:middle;font-style:italic}
.memory .mm-addr{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:.82em;fill:var(--tm-muted);text-anchor:end}
`.trim();

/** Variables for a page with no theme of its own (a standalone export). */
export const memoryVars = timingVars;
export type { Scheme };

const varsOf = (list: string) => new Map(list.split(';').map(d => d.split(':') as [string, string]));

/** The style sheet with every `var(--tm-*)` replaced by its value, for files read by something other than a browser. */
export function memoryCssFor(palette: PaletteName, scheme: 'light' | 'dark'): string {
  return resolveCssVars(MEMORY_CSS, varsOf(`${scheme === 'light' ? TM_LIGHT : TM_DARK};${paletteVars(palette, scheme)}`));
}

/** Only the rules whose text differs between the schemes: what a `prefers-color-scheme: dark` block has to say. */
export function memoryDarkOverrides(palette: PaletteName): string {
  const light = new Set(memoryCssFor(palette, 'light').split('\n'));
  return memoryCssFor(palette, 'dark').split('\n').filter(rule => !light.has(rule)).join('\n');
}

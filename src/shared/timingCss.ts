/**
 * Styles for timing diagrams, shared by the app, the PDF page and standalone exports.
 * A signal is a group whose CSS `color` is its colour, and everything in it draws in `currentColor`, so a palette colour
 * (a class) and a chosen hex colour (a `style` attribute) work the same way, with no custom property inside the file.
 * The rules read `--tm-text`, `--tm-muted` and `--tm-grid` for the surroundings, and `--tm-c0` to `--tm-c7` for the palette.
 */
import { PALETTE_SIZE, TIMING_PALETTES } from './timing/vocab.ts';
import { resolveCssVars } from './timelineCss.ts';
import type { PaletteName } from './timing/vocab.ts';

export { TIMING_PALETTES } from './timing/vocab.ts';

const colors = Array.from({ length: PALETTE_SIZE }, (_, i) => `.timing .tm-c${i}{color:var(--tm-c${i})}`).join('\n');

export const TIMING_CSS = `
.timing{margin:1.2em 0;font-family:var(--tm-font,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif);background:transparent}
.timing svg.tm{display:block;width:100%;height:auto;overflow:visible;background:transparent}
.timing .tm-title{font-size:1.3em;font-weight:650;fill:var(--tm-text)}
.timing .tm-header,.timing .tm-footer{font-size:1.04em;fill:var(--tm-muted)}
.timing .tm-name{font-size:1.04em;fill:var(--tm-text);text-anchor:end}
.timing .tm-group-name{font-size:.96em;font-weight:600;fill:var(--tm-muted);text-anchor:middle}
.timing .tm-group-line{stroke:var(--tm-muted);stroke-opacity:.6;stroke-linecap:round;fill:none}
.timing .tm-num{font-size:.88em;fill:var(--tm-muted);text-anchor:middle}
.timing .tm-grid{stroke:var(--tm-grid);stroke-opacity:var(--tm-grid-a,.4);shape-rendering:crispEdges}
.timing .tm-grid-full{stroke-opacity:var(--tm-grid-row-a,.18);stroke-dasharray:2 4}
.timing .tm-sig{color:var(--tm-text)}
.timing .tm-sig.tm-clock{color:var(--tm-muted)}
${colors}
.timing .tm-wave{fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round}
.timing .tm-z{stroke-dasharray:none}
.timing .tm-tint{fill:currentColor;fill-opacity:.12;stroke:none}
.timing .tm-solid{fill:currentColor;fill-opacity:.5;stroke:none}
.timing .tm-hatch{fill:none;stroke:currentColor;stroke-opacity:.5;stroke-width:1}
.timing .tm-bus-text{font-size:.96em;fill:var(--tm-text);text-anchor:middle}
.timing .tm-region{fill:currentColor;fill-opacity:.15;stroke:none}
.timing .tm-swatch{fill:currentColor;fill-opacity:.45;stroke:none}
.timing .tm-bracket{fill:none;stroke:var(--tm-muted);stroke-opacity:.8;stroke-linecap:round;stroke-linejoin:round}
.timing .tm-region-text,.timing .tm-legend{font-size:.96em;fill:var(--tm-muted);text-anchor:middle}
.timing .tm-legend{text-anchor:start}
.timing .tm-mark{fill:currentColor;stroke:none}
.timing .tm-dotted{stroke-dasharray:.1 4.2}
.timing .tm-z-text{font-size:.9em;font-style:italic;fill:var(--tm-muted);text-anchor:middle}
.timing .tm-drop{fill:none;stroke:var(--tm-muted);stroke-opacity:.7;stroke-dasharray:1.5 3}
.timing .tm-break{fill:none;stroke:var(--tm-muted);stroke-linecap:round}
.timing .tm-arrow{fill:none;stroke:var(--tm-text);stroke-opacity:.85;stroke-linecap:round}
.timing .tm-head,.timing .tm-dot{fill:var(--tm-text);fill-opacity:.9;stroke:none}
.timing .tm-arrow-text{font-size:.88em;font-weight:500;fill:var(--tm-text)}
.timing .tm-arrow-text.tm-mid{text-anchor:middle}
`.trim();

/** The palette's colours as custom properties for one page colour. */
export const paletteVars = (palette: PaletteName, scheme: 'light' | 'dark') =>
  TIMING_PALETTES[palette].map(([dark, light], i) => `--tm-c${i}:${scheme === 'dark' ? dark : light}`).join(';');

/** The classes of the diagrams that draw with this palette and these variables. */
const CLASSES = ['timing', 'register', 'memory', 'graph', 'logic'] as const;
const onAll = (prefix = '') => CLASSES.map(c => `${prefix}.${c}`).join(',');

const paletteRules = (prefix: string, scheme: 'light' | 'dark') =>
  (['pastel', 'vivid'] as const).map(p => CLASSES.map(c => `${prefix}.${c}.tm-${p}`).join(',') + `{${paletteVars(p, scheme)}}`).join('\n');

/**
 * Palette colours for the app: dark values by default, light ones when the document is shown in a light theme (the
 * viewer marks the article with `data-mode`). Each diagram carries its palette as a class, so two diagrams can differ.
 */
export const TIMING_APP_VARS = `${paletteRules('', 'dark')}\n${paletteRules('.doc[data-mode="light"] ', 'light')}`;

/** Fixed light values, for print: nothing here follows a theme. */
export const TIMING_PRINT_VARS = `${onAll()}{--tm-text:#1e293b;--tm-muted:#5d6878;--tm-grid:#64748b;--tm-grid-a:.4;--tm-grid-row-a:.22;--tm-font:Inter,sans-serif}\n${paletteRules('', 'light')}`;

export type Scheme = 'auto' | 'light' | 'dark';
export const TM_LIGHT = '--tm-text:#1e293b;--tm-muted:#64748b;--tm-grid:#64748b;--tm-grid-a:.35;--tm-grid-row-a:.2';
export const TM_DARK = '--tm-text:#e2e8f0;--tm-muted:#94a3b8;--tm-grid:#94a3b8;--tm-grid-a:.35;--tm-grid-row-a:.2';

/** Variables for a page with no theme of its own (a standalone export, or a first look). */
export function timingVars(palette: PaletteName, scheme: Scheme): string {
  const light = `${onAll()}{${TM_LIGHT};${paletteVars(palette, 'light')}}`;
  const dark = `${onAll()}{${TM_DARK};${paletteVars(palette, 'dark')}}`;
  return scheme === 'light' ? light : scheme === 'dark' ? dark : `${light}\n@media (prefers-color-scheme:dark){${dark}}`;
}

const varsOf = (list: string) => new Map(list.split(';').map(d => d.split(':') as [string, string]));

/**
 * The style sheet with every `var(--tm-*)` replaced by its value for one palette and scheme. An SVG file read by something
 * other than a browser (a vector editor, a converter, a wiki) does not know custom properties, so the file carries none.
 */
export function timingCssFor(palette: PaletteName, scheme: 'light' | 'dark'): string {
  return resolveCssVars(TIMING_CSS, varsOf(`${scheme === 'light' ? TM_LIGHT : TM_DARK};${paletteVars(palette, scheme)}`));
}

/** Only the rules whose text differs between the schemes: what a `prefers-color-scheme: dark` block has to say. */
export function timingDarkOverrides(palette: PaletteName): string {
  const light = new Set(timingCssFor(palette, 'light').split('\n'));
  return timingCssFor(palette, 'dark').split('\n').filter(rule => !light.has(rule)).join('\n');
}

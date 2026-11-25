/**
 * Styles for register diagrams, shared by the app, the PDF page and standalone exports. Like timing diagrams, each field is
 * a group whose CSS `color` is its colour and everything in it draws in `currentColor`, so a palette class and a chosen hex
 * colour work the same way. The rules read `--tm-text` and `--tm-muted` for the surroundings and `--tm-c0` to `--tm-c7` for
 * the palette: the same variables as timing diagrams, defined in the same places (see timingCss.ts).
 */
import { PALETTE_SIZE } from './timing/vocab.ts';
import type { PaletteName } from './timing/vocab.ts';
import { TM_DARK, TM_LIGHT, paletteVars, timingVars } from './timingCss.ts';
import type { Scheme } from './timingCss.ts';
import { resolveCssVars } from './timelineCss.ts';

const colors = Array.from({ length: PALETTE_SIZE }, (_, i) => `.register .tm-c${i}{color:var(--tm-c${i})}`).join('\n');

export const REGISTER_CSS = `
.register{margin:1.2em 0;font-family:var(--tm-font,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif);background:transparent}
.register svg.rg{display:block;width:100%;height:auto;overflow:visible;background:transparent}
.register .rg-title{font-size:1.3em;font-weight:650;fill:var(--tm-text)}
.register .rg-header,.register .rg-footer{font-size:1.04em;fill:var(--tm-muted)}
.register .rg-field{color:var(--tm-text)}
.register .rg-field.rg-reserved{color:var(--tm-muted)}
${colors}
.register .rg-box{fill:none;stroke:currentColor;stroke-linejoin:round}
.register .rg-tint{fill:currentColor;fill-opacity:.14;stroke:none}
.register .rg-solid{fill:currentColor;fill-opacity:.5;stroke:none}
.register .rg-hatch{fill:none;stroke:currentColor;stroke-opacity:.45;stroke-width:1}
.register .rg-tick{fill:none;stroke:currentColor;stroke-opacity:.55;stroke-linecap:round}
.register .rg-name{fill:var(--tm-text);text-anchor:middle}
.register .rg-attr{font-size:.88em;fill:var(--tm-muted);text-anchor:middle}
.register .rg-bitno{font-size:.82em;fill:var(--tm-muted);text-anchor:middle}
.register .rg-value{font-size:.92em;fill:var(--tm-text);text-anchor:middle;font-variant-numeric:tabular-nums}
`.trim();

/** Variables for a page with no theme of its own (a standalone export). */
export const registerVars = timingVars;
export type { Scheme };

const varsOf = (list: string) => new Map(list.split(';').map(d => d.split(':') as [string, string]));

/** The style sheet with every `var(--tm-*)` replaced by its value, for files read by something other than a browser. */
export function registerCssFor(palette: PaletteName, scheme: 'light' | 'dark'): string {
  return resolveCssVars(REGISTER_CSS, varsOf(`${scheme === 'light' ? TM_LIGHT : TM_DARK};${paletteVars(palette, scheme)}`));
}

/** Only the rules whose text differs between the schemes: what a `prefers-color-scheme: dark` block has to say. */
export function registerDarkOverrides(palette: PaletteName): string {
  const light = new Set(registerCssFor(palette, 'light').split('\n'));
  return registerCssFor(palette, 'dark').split('\n').filter(rule => !light.has(rule)).join('\n');
}

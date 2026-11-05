// Theme schema, validation and contrast maths. Pure code, shared by the server and the browser.

export type TokenType = 'color' | 'alpha-color' | 'font' | 'length' | 'number';
export interface TokenSpec { key: string; label: string; type: TokenType; group: string; hint?: string }

export const GROUPS = ['Surfaces', 'Text', 'Accent and links', 'Status', 'Callouts', 'Code', 'Syntax colours', 'Typography', 'Shape'] as const;

const t = (group: string, key: string, label: string, type: TokenType, hint?: string): TokenSpec => ({ key, label, type, group, hint });
export const TOKENS: TokenSpec[] = [
  t('Surfaces', 'bg', 'Page background', 'color'),
  t('Surfaces', 'surface', 'Panels and tables', 'color'),
  t('Surfaces', 'surface-2', 'Raised surfaces', 'color'),
  t('Surfaces', 'border', 'Borders and rules', 'color'),
  t('Surfaces', 'image-backing', 'Behind transparent images', 'color', 'Diagrams with transparent backgrounds sit on this colour.'),
  t('Text', 'text', 'Body text', 'color'),
  t('Text', 'text-muted', 'Secondary text', 'color'),
  t('Text', 'heading', 'Headings', 'color'),
  t('Accent and links', 'accent', 'Accent', 'color'),
  t('Accent and links', 'accent-soft', 'Accent tint', 'alpha-color'),
  t('Accent and links', 'link', 'Links', 'color'),
  t('Accent and links', 'selection', 'Text selection', 'alpha-color'),
  t('Status', 'danger', 'Danger', 'color'),
  t('Status', 'warning', 'Warning', 'color'),
  t('Status', 'success', 'Success', 'color'),
  t('Status', 'info', 'Info', 'color'),
  t('Callouts', 'note-bg', 'Note background', 'alpha-color'),
  t('Callouts', 'tip-bg', 'Tip background', 'alpha-color'),
  t('Callouts', 'warning-bg', 'Warning background', 'alpha-color'),
  t('Callouts', 'caution-bg', 'Caution background', 'alpha-color'),
  t('Code', 'code-bg', 'Code block background', 'color'),
  t('Code', 'code-inline-bg', 'Inline code background', 'alpha-color'),
  t('Syntax colours', 'shiki-foreground', 'Plain code', 'color'),
  t('Syntax colours', 'shiki-keyword', 'Keywords', 'color'),
  t('Syntax colours', 'shiki-function', 'Functions', 'color'),
  t('Syntax colours', 'shiki-string', 'Strings', 'color'),
  t('Syntax colours', 'shiki-string-expression', 'String expressions', 'color'),
  t('Syntax colours', 'shiki-constant', 'Constants and types', 'color'),
  t('Syntax colours', 'shiki-parameter', 'Parameters', 'color'),
  t('Syntax colours', 'shiki-comment', 'Comments', 'color'),
  t('Syntax colours', 'shiki-punctuation', 'Punctuation', 'color'),
  t('Syntax colours', 'shiki-link', 'Links in code', 'color'),
  t('Typography', 'font-body', 'Body font', 'font', 'A font stack. Only fonts installed on your machine or bundled with the tool will show.'),
  t('Typography', 'font-mono', 'Code font', 'font'),
  t('Typography', 'font-size', 'Base size', 'length', 'For example 16px or 1rem.'),
  t('Typography', 'line-height', 'Line height', 'number', 'Between 1 and 2.5.'),
  t('Typography', 'content-width', 'Reading width', 'length', 'For example 880px.'),
  t('Shape', 'radius', 'Corner radius', 'length'),
];
export const TOKEN_KEYS = new Set(TOKENS.map(x => x.key));
export const specOf = (key: string) => TOKENS.find(x => x.key === key);

export interface ThemeDef {
  id: string;
  name: string;
  mode: 'dark' | 'light';
  /** Another theme to start from. Tokens not listed here come from it. */
  extends?: string;
  tokens: Record<string, string>;
  /** Extra CSS applied to document content only. */
  customCss?: string;
}
export interface ResolvedTheme {
  id: string;
  name: string;
  mode: 'dark' | 'light';
  tokens: Record<string, string>;
  customCss: string;
}

export const ID_RE = /^[a-z0-9][a-z0-9-]{0,40}$/;

const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const CHANNEL = String.raw`(?:25[0-5]|2[0-4]\d|1?\d?\d)`;
const ALPHA = String.raw`(?:0|1|0?\.\d{1,3}|1\.0)`;
const RGB = new RegExp(String.raw`^rgb\(\s*${CHANNEL}\s*,\s*${CHANNEL}\s*,\s*${CHANNEL}\s*\)$`);
const RGBA = new RegExp(String.raw`^rgba\(\s*${CHANNEL}\s*,\s*${CHANNEL}\s*,\s*${CHANNEL}\s*,\s*${ALPHA}\s*\)$`);

/** Returns an error message, or null when the value is acceptable for the token. */
export function validateTokenValue(spec: TokenSpec, value: unknown): string | null {
  if (typeof value !== 'string') return 'must be text';
  const v = value.trim();
  switch (spec.type) {
    case 'color':
      return HEX.test(v) || RGB.test(v) ? null : 'use a hex colour like #1a2b3c, or rgb(26, 43, 60)';
    case 'alpha-color':
      return HEX.test(v) || RGB.test(v) || RGBA.test(v) ? null : 'use a hex colour, rgb(…) or rgba(…, 0.2)';
    case 'font':
      return /^[A-Za-z0-9 ,'"._-]{1,160}$/.test(v) ? null : 'a list of font names, separated by commas';
    case 'length':
      return /^\d{1,4}(\.\d{1,3})?(px|rem|em)$/.test(v) ? null : 'a size like 16px or 1.1rem';
    case 'number':
      return /^\d(\.\d{1,2})?$/.test(v) && Number(v) >= 1 && Number(v) <= 2.5 ? null : 'a number from 1 to 2.5';
  }
}

const CSS_FORBIDDEN: Array<[RegExp, string]> = [
  [/@import/i, '@import is not allowed'],
  [/<\/?[a-z!]/i, 'HTML is not allowed in CSS'],
  [/expression\s*\(/i, 'expression() is not allowed'],
  [/javascript:/i, 'javascript: is not allowed'],
  [/url\s*\(\s*(?!["']?data:image\/)/i, 'url() may only point at data:image/ values'],
  [/-moz-binding|behavior\s*:/i, 'that property is not allowed'],
];
export const MAX_CUSTOM_CSS = 20_000;

export function validateCustomCss(css: unknown): string | null {
  if (typeof css !== 'string') return 'must be text';
  if (css.length > MAX_CUSTOM_CSS) return `must be under ${MAX_CUSTOM_CSS} characters`;
  for (const [re, why] of CSS_FORBIDDEN) if (re.test(css)) return why;
  return null;
}

/** Checks an untrusted theme (a file, an upload, a request body). Unknown tokens are refused. */
export function validateThemeDef(input: unknown): { ok: true; theme: ThemeDef } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return { ok: false, errors: ['a theme must be an object'] };
  const o = input as Record<string, unknown>;
  const allowed = new Set(['id', 'name', 'mode', 'extends', 'tokens', 'customCss']);
  for (const k of Object.keys(o)) if (!allowed.has(k)) errors.push(`unknown field "${k}"`);
  if (typeof o.id !== 'string' || !ID_RE.test(o.id)) errors.push('id must be lowercase letters, digits and hyphens (up to 41 characters)');
  if (typeof o.name !== 'string' || !o.name.trim() || o.name.length > 60 || /[\u0000-\u001f<>]/.test(o.name)) errors.push('name must be 1 to 60 characters, without control characters or < >');
  if (o.mode !== 'dark' && o.mode !== 'light') errors.push('mode must be "dark" or "light"');
  if (o.extends !== undefined && (typeof o.extends !== 'string' || !ID_RE.test(o.extends))) errors.push('extends must be a theme id');
  const tokens: Record<string, string> = {};
  if (typeof o.tokens !== 'object' || o.tokens === null || Array.isArray(o.tokens)) errors.push('tokens must be an object');
  else for (const [k, v] of Object.entries(o.tokens as Record<string, unknown>)) {
    const spec = specOf(k);
    if (!spec) { errors.push(`unknown token "${k}"`); continue; }
    const problem = validateTokenValue(spec, v);
    if (problem) errors.push(`${k}: ${problem}`); else tokens[k] = (v as string).trim();
  }
  if (o.customCss !== undefined) { const p = validateCustomCss(o.customCss); if (p) errors.push(`customCss: ${p}`); }
  if (errors.length) return { ok: false, errors };
  const theme: ThemeDef = { id: o.id as string, name: (o.name as string).trim(), mode: o.mode as 'dark' | 'light', tokens };
  if (o.extends) theme.extends = o.extends as string;
  if (typeof o.customCss === 'string' && o.customCss.trim()) theme.customCss = o.customCss;
  return { ok: true, theme };
}

// ---- Contrast (WCAG 2.x) ----

interface Rgba { r: number; g: number; b: number; a: number }

export function parseColor(value: string): Rgba | null {
  const v = value.trim();
  if (HEX.test(v)) {
    let h = v.slice(1);
    if (h.length <= 4) h = [...h].map(c => c + c).join('');
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  const m = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(v);
  return m ? { r: +m[1]!, g: +m[2]!, b: +m[3]!, a: m[4] === undefined ? 1 : +m[4] } : null;
}

const over = (top: Rgba, under: Rgba): Rgba => ({
  r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1,
});
const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const luminance = (c: Rgba) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);

export function contrastRatio(fg: string, bg: string, page = '#000000'): number | null {
  const f = parseColor(fg), b = parseColor(bg), p = parseColor(page);
  if (!f || !b || !p) return null;
  const back = over(b, over(p, { r: 0, g: 0, b: 0, a: 1 }));   // translucent backgrounds sit on the page colour
  const front = over(f, back);
  const [hi, lo] = [luminance(front), luminance(back)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

export interface ContrastRow { label: string; fg: string; bg: string; ratio: number; level: 'AAA' | 'AA' | 'large' | 'fail' }

const PAIRS: Array<[string, string, string]> = [
  ['Body text on page', 'text', 'bg'],
  ['Body text on panels', 'text', 'surface'],
  ['Secondary text on page', 'text-muted', 'bg'],
  ['Secondary text on panels', 'text-muted', 'surface'],
  ['Headings on page', 'heading', 'bg'],
  ['Links on page', 'link', 'bg'],
  ['Accent on page', 'accent', 'bg'],
  ['Danger on page (broken links)', 'danger', 'bg'],
  ['Text in inline code', 'text', 'code-inline-bg'],
  ['Text in notes', 'text', 'note-bg'],
  ['Text in tips', 'text', 'tip-bg'],
  ['Text in warnings', 'text', 'warning-bg'],
  ['Text in cautions', 'text', 'caution-bg'],
  ['Note label', 'info', 'note-bg'],
  ['Tip label', 'success', 'tip-bg'],
  ['Warning label', 'warning', 'warning-bg'],
  ['Caution label', 'danger', 'caution-bg'],
  ...['foreground', 'keyword', 'function', 'string', 'string-expression', 'constant', 'parameter', 'comment', 'punctuation', 'link']
    .map((k): [string, string, string] => [`Code: ${k.replace('-', ' ')}`, `shiki-${k}`, 'code-bg']),
];

export function contrastReport(tokens: Record<string, string>): ContrastRow[] {
  const rows: ContrastRow[] = [];
  for (const [label, fg, bg] of PAIRS) {
    const f = tokens[fg], b = tokens[bg];
    if (!f || !b || !tokens.bg) continue;
    const ratio = contrastRatio(f, b, tokens.bg);
    if (ratio === null) continue;
    rows.push({ label, fg, bg, ratio, level: ratio >= 7 ? 'AAA' : ratio >= 4.5 ? 'AA' : ratio >= 3 ? 'large' : 'fail' });
  }
  return rows;
}

import { PALETTE_NAMES, TIMELINE_PALETTE } from './vocab.ts';

/** A fill and the text colour that reads on it, both plain `#rrggbb`. */
export interface Paint { fill: string; on: string }

type Rgb = [number, number, number];

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const toHex = (c: Rgb) => `#${c.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;

function fromHex(hex: string): Rgb {
  const h = hex.slice(1);
  const f = h.length === 3 ? [...h].map(c => c + c).join('') : h;
  return [0, 2, 4].map(i => parseInt(f.slice(i, i + 2), 16)) as Rgb;
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function luminance([r, g, b]: Rgb): number {
  const lin = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

const DARK_TEXT = '#2e1a01';
/** White text, unless that is hard to read on the fill (a light one), where dark text is used. Bars are large, bold text. */
export function textOn(fill: string): string {
  const L = luminance(fromHex(fill));
  return 1.05 / (L + 0.05) >= 3.2 ? '#fff' : DARK_TEXT;
}

/**
 * A colour as written in a timeline: a palette name (`teal`), a palette number, or hex (`#0a8`, `#00aa88`).
 * Returns it as `#rrggbb`, or null when it is none of these.
 */
export function parseColor(v: unknown): string | null {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 0 && v < TIMELINE_PALETTE.length ? TIMELINE_PALETTE[v]![0] : null;
  if (typeof v !== 'string') return null;
  const s = v.trim();
  const i = (PALETTE_NAMES as readonly string[]).indexOf(s.toLowerCase());
  if (i >= 0) return TIMELINE_PALETTE[i]![0];
  return HEX.test(s) ? toHex(fromHex(s)) : null;
}

/** The most distinct shades of one colour before they start to look alike and the sequence repeats. */
export const MAX_SHADES = 6;

/**
 * `count` colours for the phases of one type. One colour gives shades of it, darkest first (the first stage is the
 * strongest, later ones fade); two colours give a ramp from the first to the second. With a single phase the colour is as written.
 */
export function shades(colors: readonly string[], count: number): Paint[] {
  const n = Math.max(1, Math.min(count, MAX_SHADES));
  const out: string[] = [];
  for (let k = 0; k < n; k++) {
    const f = n === 1 ? 0 : k / (n - 1);
    const a = fromHex(colors[0]!);
    if (colors.length > 1) out.push(toHex(mix(a, fromHex(colors[1]!), f)));
    else if (n === 1) out.push(toHex(a));
    else {
      const t = -0.22 + 0.6 * f;                       // from darker than the colour to lighter than it
      out.push(toHex(t < 0 ? mix(a, [0, 0, 0], -t) : mix(a, [255, 255, 255], t)));
    }
  }
  return out.map(fill => ({ fill, on: textOn(fill) }));
}

export const paintOf = (fill: string): Paint => ({ fill, on: textOn(fill) });

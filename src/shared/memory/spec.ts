import { parseDocument } from 'yaml';
import { TimelineError, fail, isObj, locate, oneOf, only, text } from '../timeline/spec.ts';
import { attrLines, flag, fontFamily, fontWeight, numberIn, paintOf, parseColors, resolveTypes, token, wholeIn } from '../register/spec.ts';
import type { Paint } from '../timing/spec.ts';
import { FILLS, ORDERS, PALETTES, SCALES, keyNames } from './vocab.ts';
import type { PaletteName } from './vocab.ts';

// A memory map's mistakes are reported the same way as a timeline's: the same error, found in the source the same way.
export { TimelineError as MemoryError } from '../timeline/spec.ts';
export type { Paint } from '../timing/spec.ts';

export const LIMITS = { bytes: 64 * 1024, regions: 100, label: 60, attr: 4 };

export interface Region {
  name: string;
  base: bigint;
  /** The last address, inclusive. */
  end: bigint;
  size: bigint;
  type: string | null;
  paint: Paint | null;
  attr: string[];
}

/** The unmapped space between two regions, or before the first and after the last when they do not fill the space. */
export interface Gap { base: bigint; end: bigint }

export interface Style {
  palette: PaletteName;
  lineWidth: number;
  fontSize: number;
  font: string | null;
  fontWeight: number;
  boxWidth: number;
  rowHeight: number;
  fill: (typeof FILLS)[number];
}

export interface Memory {
  title: string;
  id: string;
  /** The width of an address in bits. */
  width: number;
  /** In address order, lowest first. */
  regions: Region[];
  order: (typeof ORDERS)[number];
  scale: (typeof SCALES)[number];
  gaps: boolean;
  style: Style;
  types: Array<{ name: string; paint: Paint }>;
  warnings: string[];
}

/** An address: a whole number, or text like 0x2000_0000. */
function address(v: unknown, where: string, max: bigint): bigint {
  let n: bigint | null = null;
  if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) n = BigInt(v);
  else if (typeof v === 'string' && /^(0[xX][0-9a-fA-F][0-9a-fA-F_]*|\d[\d_]*)$/.test(v.trim()) && !/_$/.test(v.trim())) n = BigInt(v.trim().replace(/_/g, ''));
  if (n === null) throw fail(`${where} must be a whole number such as 0x2000_0000. Write one larger than 9007199254740991 as text.`, where);
  if (n > max) throw fail(`${where} does not fit in the address width (${max.toString(16).length * 4} bits). Raise width.`, where);
  return n;
}

const UNITS: Record<string, bigint> = { '': 1n, k: 1024n, m: 1024n ** 2n, g: 1024n ** 3n, t: 1024n ** 4n };

/** A size: bytes, or 64K, 1M, 2G, 1.5M (powers of 1024), or hex. */
function sizeOf(v: unknown, where: string): bigint {
  if (typeof v === 'number' && Number.isSafeInteger(v) && v > 0) return BigInt(v);
  if (typeof v === 'string') {
    const s = v.trim().replace(/_/g, '');
    if (/^0[xX][0-9a-fA-F]+$/.test(s) && BigInt(s) > 0n) return BigInt(s);
    const m = /^(\d+(?:\.\d+)?)\s*([kKmMgGtT]?)(?:i?[bB])?$/.exec(s);
    if (m) {
      const [whole, frac = ''] = m[1]!.split('.');
      const unit = UNITS[m[2]!.toLowerCase()]!;
      const bytes = BigInt(whole!) * unit + (frac ? (BigInt(frac) * unit) / 10n ** BigInt(frac.length) : 0n);
      if (bytes > 0n) return bytes;
    }
  }
  throw fail(`${where} must be a size such as 4096, 64K, 1M, 2G or 0x10000.`, where);
}

function parseStyle(v: unknown): Style {
  const base: Style = { palette: 'pastel', lineWidth: 1.4, fontSize: 12, font: null, fontWeight: 500, boxWidth: 260, rowHeight: 40, fill: 'tint' };
  if (v === undefined) return base;
  if (!isObj(v)) throw fail('style must be a set of settings (palette, colors, line-width, ...).', 'style');
  only(v, keyNames('style'), 'style');
  return {
    palette: v.palette === undefined ? base.palette : oneOf(v.palette, PALETTES, 'style.palette'),
    lineWidth: v['line-width'] === undefined ? base.lineWidth : numberIn(v['line-width'], 1, 4, 'style.line-width'),
    fontSize: v['font-size'] === undefined ? base.fontSize : numberIn(v['font-size'], 8, 24, 'style.font-size'),
    font: v.font === undefined ? null : fontFamily(v.font),
    fontWeight: v['font-weight'] === undefined ? base.fontWeight : fontWeight(v['font-weight']),
    boxWidth: v['box-width'] === undefined ? base.boxWidth : numberIn(v['box-width'], 120, 600, 'style.box-width'),
    rowHeight: v['row-height'] === undefined ? base.rowHeight : numberIn(v['row-height'], 24, 120, 'style.row-height'),
    fill: v.fill === undefined ? base.fill : oneOf(v.fill, FILLS, 'style.fill'),
  };
}

function build(raw: unknown): Memory {
  if (!isObj(raw)) throw fail('A memory map is a set of settings: title, regions, and so on.', 'the map');
  only(raw, keyNames('top'), 'the map');
  const style = parseStyle(raw.style);
  const colors = parseColors(isObj(raw.style) ? raw.style.colors : undefined);
  if (!Array.isArray(raw.regions) || raw.regions.length === 0) throw fail('A memory map needs "regions": a list with at least one region.', 'regions');
  if (raw.regions.length > LIMITS.regions) throw fail(`A memory map can have at most ${LIMITS.regions} regions.`, 'regions');
  const width = raw.width === undefined ? 32 : wholeIn(raw.width, 8, 128, 'width');
  const max = (1n << BigInt(width)) - 1n;

  const typeNames: string[] = [];
  raw.regions.forEach((r, i) => { if (isObj(r) && r.type !== undefined) { const t = text(r.type, `regions[${i}].type`, 60); if (!typeNames.includes(t)) typeNames.push(t); } });
  const types = resolveTypes(typeNames, colors);

  const parsed = raw.regions.map((r, i) => {
    const at = `regions[${i}]`;
    if (!isObj(r)) throw fail(`${at} must be a set of settings (name, base, size, ...).`, at);
    only(r, keyNames('region'), at);
    if (r.base === undefined) throw fail(`${at} needs a "base": its first address.`, at);
    if (r.size === undefined && r.end === undefined) throw fail(`${at} needs a "size" or an "end".`, at);
    if (r.size !== undefined && r.end !== undefined) throw fail(`${at} has both size and end: give one.`, `${at}.end`);
    const base = address(r.base, `${at}.base`, max);
    const end = r.end !== undefined ? address(r.end, `${at}.end`, max) : base + sizeOf(r.size, `${at}.size`) - 1n;
    if (end < base) throw fail(`${at}.end is before its base.`, `${at}.end`);
    if (end > max) throw fail(`${at}: the region runs past the top of the address space (${width} bits). Raise width, or make it smaller.`, `${at}.size`);
    const type = r.type === undefined ? null : String(r.type).trim();
    let paint: Paint | null = null;
    if (r.color !== undefined) paint = paintOf(r.color, `${at}.color`);
    else if (type !== null) paint = types.find(t => t.name === type)!.paint;
    return {
      at, name: text(r.name, `${at}.name`, LIMITS.label), base, end, size: end - base + 1n, type, paint,
      attr: (() => { const a = attrLines(r.attr, `${at}.attr`); if (a.length > LIMITS.attr) throw fail(`${at}.attr can have at most ${LIMITS.attr} lines.`, `${at}.attr`); return a; })(),
    };
  });

  const regions = [...parsed].sort((a, b) => (a.base < b.base ? -1 : a.base > b.base ? 1 : 0));
  for (let k = 1; k < regions.length; k++) {
    const prev = regions[k - 1]!, cur = regions[k]!;
    if (cur.base <= prev.end) throw fail(`${cur.at}.base: ${cur.name} overlaps ${prev.name}, which ends at ${hexOf(prev.end)}.`, `${cur.at}.base`);
  }
  return {
    title: raw.title === undefined ? '' : text(raw.title, 'title', 160),
    id: raw.id === undefined ? '' : token(raw.id, 'id'),
    width,
    regions: regions.map(({ at: _at, ...r }) => r),
    order: raw.order === undefined ? 'high-top' : oneOf(raw.order, ORDERS, 'order'),
    scale: raw.scale === undefined ? 'equal' : oneOf(raw.scale, SCALES, 'scale'),
    gaps: raw.gaps === undefined ? true : flag(raw.gaps, 'gaps'),
    style, types, warnings: [],
  };
}

export const hexOf = (n: bigint, digits = 1) => `0x${n.toString(16).toUpperCase().padStart(digits, '0')}`;

/** 65536 as "64 KB", 1 as "1 B": the largest unit that divides it evenly, or one decimal place if none does. */
export function sizeText(n: bigint): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0, v = n;
  while (i < units.length - 1 && v % 1024n === 0n && v >= 1024n) { v /= 1024n; i++; }
  if (v >= 1024n && i < units.length - 1) {
    // Not a round number in a unit that keeps it short: show the largest unit that is at least 1, with one decimal place.
    let f = Number(v);
    while (f >= 1024 && i < units.length - 1) { f /= 1024; i++; }
    return `${Math.round(f * 10) / 10} ${units[i]}`;
  }
  return `${v} ${units[i]}`;
}

/** The unmapped stretches inside the address space, between regions (in order of address). Space before the first or after the last is not a gap. */
export function gapsOf(m: Memory): Gap[] {
  const out: Gap[] = [];
  for (let k = 1; k < m.regions.length; k++) {
    const a = m.regions[k - 1]!.end + 1n, b = m.regions[k]!.base - 1n;
    if (b >= a) out.push({ base: a, end: b });
  }
  return out;
}

/** Reads the YAML inside a ```memory block. Throws MemoryError for anything an author can fix. */
export function parseMemory(source: string): Memory {
  if (source.length > LIMITS.bytes) throw new TimelineError(`The memory map is larger than ${LIMITS.bytes / 1024} KB.`);
  const doc = parseDocument(source, { version: '1.2', schema: 'core', uniqueKeys: true });
  if (doc.errors.length) {
    const e = doc.errors[0]!;
    throw new TimelineError(e.message.split('\n')[0]!, e.linePos?.[0]?.line);
  }
  let raw: unknown;
  try { raw = doc.toJS({ maxAliasCount: 0 }); } catch { throw new TimelineError('YAML aliases (&, *) are not allowed in a memory map.'); }
  try {
    return build(raw);
  } catch (e) {
    if (e instanceof TimelineError && e.path && e.line === undefined) locate(doc, source, e);
    throw e;
  }
}

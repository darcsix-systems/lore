import { parseDocument } from 'yaml';
import { TimelineError, fail, isObj, locate, oneOf, only, text } from '../timeline/spec.ts';
import { DIRECTIONS, FILLS, LANE_ORDERS, NUMBERS, ORDERS, PALETTES, PALETTE_NAMES, PALETTE_SIZE, ROTATES, keyNames } from './vocab.ts';
import type { PaletteName } from './vocab.ts';
import type { Paint } from '../timing/spec.ts';

// A register diagram's mistakes are reported the same way as a timeline's: the same error, found in the source the same way.
export { TimelineError as RegisterError } from '../timeline/spec.ts';
export type { Paint } from '../timing/spec.ts';

export const LIMITS = { bytes: 64 * 1024, bits: 512, fields: 128, lanes: 32, attr: 12, label: 60 };

export interface Field {
  /** Empty for a reserved field with no name. */
  name: string;
  /** The lowest bit of the field, counting from 0. */
  lo: number;
  /** How many bits wide it is. */
  width: number;
  attr: string[];
  /** One digit per bit, most significant first, or null. */
  value: string | null;
  type: string | null;
  paint: Paint | null;
  reserved: boolean;
  rotate: 'auto' | 'never';
  /** `access` (RW, RO, ...), shown as the first line under the field and as a column in a register map. */
  access: string;
  /** What the field is for, shown in a register map. Not drawn in the diagram. */
  desc: string;
}

export interface Style {
  palette: PaletteName;
  lineWidth: number;
  fontSize: number;
  font: string | null;
  fontWeight: number;
  bitWidth: number;
  rowHeight: number;
  /** True when the author set `row-height`: every lane is then that tall. Otherwise a lane grows to fit a sideways name. */
  rowFixed: boolean;
  laneGap: number;
  bitTicks: boolean;
  fill: (typeof FILLS)[number];
}

export interface Register {
  title: string;
  id: string;
  header: string;
  footer: string;
  bits: number;
  lanes: number;
  direction: (typeof DIRECTIONS)[number];
  laneOrder: (typeof LANE_ORDERS)[number];
  numbers: (typeof NUMBERS)[number];
  /** In order of bit position, lowest first, with the gaps filled by unnamed reserved fields. */
  fields: Field[];
  style: Style;
  types: Array<{ name: string; paint: Paint }>;
  /** Things that draw but are probably not what the author meant. `lore check` reports them as warnings. */
  warnings: string[];
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function paintOf(v: unknown, where: string): Paint {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < PALETTE_SIZE) return { palette: v };
  if (typeof v === 'string') {
    const s = v.trim();
    const i = (PALETTE_NAMES as readonly string[]).indexOf(s.toLowerCase());
    if (i >= 0) return { palette: i };
    if (HEX.test(s)) {
      const h = s.slice(1).toLowerCase();
      return { hex: `#${h.length === 3 ? [...h].map(c => c + c).join('') : h}` };
    }
  }
  throw fail(`${where}: "${String(v)}" is not a colour. Use a name (${PALETTE_NAMES.join(', ')}), a number 0 to ${PALETTE_SIZE - 1}, or hex like #0a8.`, where);
}

export function numberIn(v: unknown, lo: number, hi: number, where: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw fail(`${where} must be a number from ${lo} to ${hi}.`, where);
  return v;
}

export function wholeIn(v: unknown, lo: number, hi: number, where: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw fail(`${where} must be a whole number from ${lo} to ${hi}.`, where);
  return v;
}

export function flag(v: unknown, where: string): boolean {
  if (v === true) return true;
  if (v === false) return false;
  throw fail(`${where} must be true or false.`, where);
}

/** A font name or list. It becomes an attribute of the drawing, and in a file it may be read as CSS, so only the characters of font names are allowed. */
export function fontFamily(v: unknown): string {
  const s = text(v, 'style.font', 100);
  if (!/^[\w ,.'"-]+$/.test(s)) throw fail('style.font may have only letters, digits, spaces, commas, dots, quotes and hyphens, such as "Inter, sans-serif".', 'style.font');
  return s;
}

export function fontWeight(v: unknown): number {
  const w = v === 'normal' ? 400 : v === 'bold' ? 700 : v;
  if (typeof w !== 'number' || ![400, 500, 600, 700].includes(w)) throw fail('style.font-weight must be 400, 500, 600 or 700 (or normal or bold).', 'style.font-weight');
  return w;
}

/** A field value such as 0x1F, 0b0101 or 5, as one digit per bit, most significant first. */
export function valueDigits(v: unknown, width: number, where: string): string {
  let n: bigint;
  try {
    if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) n = BigInt(v);
    else if (typeof v === 'string' && /^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|\d+)$/.test(v.trim())) n = BigInt(v.trim().replace(/_/g, ''));
    else throw new Error('no');
  } catch { throw fail(`${where} must be a whole number such as 5, 0x1F or 0b0101. Write a number larger than 9007199254740991 as text.`, where); }
  if (n >= (1n << BigInt(width))) throw fail(`${where} does not fit in ${width} bit${width === 1 ? '' : 's'}.`, where);
  return n.toString(2).padStart(width, '0');
}

export function attrLines(v: unknown, where: string): string[] {
  if (v === undefined) return [];
  const list = Array.isArray(v) ? v : [v];
  if (list.length > LIMITS.attr) throw fail(`${where} can have at most ${LIMITS.attr} lines.`, where);
  return list.map((x, i) => text(x, Array.isArray(v) ? `${where}[${i}]` : where, LIMITS.label));
}

/** The colour of each type of field: the ones named in `style.colors` keep theirs, the rest take the next free place in the palette. */
export function resolveTypes(typeNames: string[], colors: Map<string, Paint>): Array<{ name: string; paint: Paint }> {
  for (const name of colors.keys()) if (!typeNames.includes(name)) throw fail(`style.colors names "${name}", but no field has that type.`, 'style');
  const taken = new Set([...colors.values()].flatMap(p => ('palette' in p ? [p.palette] : [])));
  let nextFree = 0;
  return typeNames.map(name => {
    let paint = colors.get(name);
    if (!paint) { while (taken.has(nextFree % PALETTE_SIZE) && taken.size < PALETTE_SIZE) nextFree++; paint = { palette: nextFree++ % PALETTE_SIZE }; }
    return { name, paint };
  });
}

/** Builds a register from settings already read from YAML (a `register` block, or one entry of a register map). */
export function buildRegister(raw: unknown, shared?: Array<{ name: string; paint: Paint }>): Register {
  if (!isObj(raw)) throw fail('A register diagram is a set of settings: title, bits, fields, and so on.', 'the diagram');
  only(raw, keyNames('top'), 'the diagram');
  const style = parseStyle(raw.style);
  const colors = parseColors(isObj(raw.style) ? raw.style.colors : undefined);

  if (!Array.isArray(raw.fields) || raw.fields.length === 0) throw fail('A register diagram needs "fields": a list with at least one field.', 'fields');
  if (raw.fields.length > LIMITS.fields) throw fail(`A register can have at most ${LIMITS.fields} fields.`, 'fields');
  const order = raw.order === undefined ? 'lsb-first' : oneOf(raw.order, ORDERS, 'order');

  // Types and their colours. A register map works them out once for all of its registers, so a type has one colour throughout.
  const typeNames: string[] = [];
  raw.fields.forEach((f, i) => { if (isObj(f) && f.type !== undefined) { const t = text(f.type, `fields[${i}].type`, 60); if (!typeNames.includes(t)) typeNames.push(t); } });
  const types = shared ?? resolveTypes(typeNames, colors);

  const parsed = raw.fields.map((f, i) => {
    const at = `fields[${i}]`;
    if (!isObj(f)) throw fail(`${at} must be a set of settings (name, bits, ...).`, at);
    only(f, keyNames('field'), at);
    if (f.bits === undefined) throw fail(`${at} needs "bits": how many bits wide it is.`, at);
    const width = wholeIn(f.bits, 1, LIMITS.bits, `${at}.bits`);
    if (f.value !== undefined && f.reset !== undefined) throw fail(`${at} has both value and reset: they are the same thing here, so give one.`, `${at}.reset`);
    const given = f.value ?? f.reset;
    const name = f.name === undefined ? '' : text(f.name, `${at}.name`, LIMITS.label);
    const type = f.type === undefined ? null : String(f.type).trim();
    let paint: Paint | null = null;
    if (f.color !== undefined) paint = paintOf(f.color, `${at}.color`);
    else if (type !== null) paint = types.find(t => t.name === type)!.paint;
    return {
      at, width, name, type, paint,
      attr: [...(f.access === undefined ? [] : [text(f.access, `${at}.access`, LIMITS.label)]), ...attrLines(f.attr, `${at}.attr`)],
      access: f.access === undefined ? '' : text(f.access, `${at}.access`, LIMITS.label),
      desc: f.desc === undefined ? '' : text(f.desc, `${at}.desc`, 400),
      value: given === undefined ? null : valueDigits(given, width, f.value === undefined ? `${at}.reset` : `${at}.value`),
      reserved: f.reserved === undefined ? name === '' : flag(f.reserved, `${at}.reserved`),
      rotate: f.rotate === undefined ? 'auto' as const : oneOf(f.rotate, ROTATES, `${at}.rotate`),
    };
  });
  const listed = order === 'lsb-first' ? parsed : [...parsed].reverse();
  const sum = listed.reduce((a, f) => a + f.width, 0);

  let bits = sum;
  if (raw.bits !== undefined) {
    bits = wholeIn(raw.bits, 1, LIMITS.bits, 'bits');
    if (sum > bits) throw fail(`The fields add up to ${sum} bits, more than bits: ${bits}.`, 'bits');
  }
  // By default a lane holds at most 32 bits: the smallest number of lanes that gets there and divides the width evenly.
  let lanes: number;
  if (raw.lanes === undefined) { lanes = Math.max(1, Math.ceil(bits / 32)); while (bits % lanes !== 0) lanes++; if (lanes > LIMITS.lanes) throw fail(`${bits} bits cannot be split into lanes of at most 32 bits that divide it evenly. Say how many lanes you want.`, 'bits'); }
  else lanes = wholeIn(raw.lanes, 1, LIMITS.lanes, 'lanes');
  if (bits % lanes !== 0) throw fail(`${bits} bits do not divide into ${lanes} lanes. Choose a number of lanes that divides ${bits} evenly.`, 'lanes');

  // Lay the fields from bit 0 up, and fill any gap at the top with a reserved field.
  const fields: Field[] = [];
  let lo = 0;
  for (const f of listed) {
    fields.push({ name: f.name, lo, width: f.width, attr: f.attr, value: f.value, type: f.type, paint: f.paint, reserved: f.reserved, rotate: f.rotate, access: f.access, desc: f.desc });
    lo += f.width;
  }
  if (lo < bits) fields.push({ name: '', lo, width: bits - lo, attr: [], value: null, type: null, paint: null, reserved: true, rotate: 'auto', access: '', desc: '' });

  return {
    title: raw.title === undefined ? '' : text(raw.title, 'title', 160),
    id: raw.id === undefined ? '' : token(raw.id, 'id'),
    header: raw.header === undefined ? '' : text(raw.header, 'header', 160),
    footer: raw.footer === undefined ? '' : text(raw.footer, 'footer', 160),
    bits, lanes,
    direction: raw.direction === undefined ? 'msb-left' : oneOf(raw.direction, DIRECTIONS, 'direction'),
    laneOrder: raw['lane-order'] === undefined ? 'msb-top' : oneOf(raw['lane-order'], LANE_ORDERS, 'lane-order'),
    numbers: raw.numbers === undefined ? 'edges' : oneOf(raw.numbers, NUMBERS, 'numbers'),
    fields, style, types, warnings: fieldWarnings(fields),
  };
}

function fieldWarnings(fields: Field[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const f of fields) {
    if (f.name) { if (seen.has(f.name)) out.push(`Two fields are called ${f.name}.`); seen.add(f.name); }
  }
  return [...new Set(out)];
}

export function token(v: unknown, where: string): string {
  const s = text(v, where, 30);
  if (!/^[A-Za-z][\w-]*$/.test(s)) throw fail(`${where} "${s}" must be a short token: letters, digits, "-" or "_", starting with a letter. It is for exporting.`, where);
  return s;
}

/** `style.colors`: the colour chosen for each type of field. */
export function parseColors(v: unknown): Map<string, Paint> {
  const out = new Map<string, Paint>();
  if (v === undefined) return out;
  if (!isObj(v)) throw fail('style.colors must be a set of type: colour pairs, like { control: mint }.', 'style');
  for (const [name, c] of Object.entries(v)) out.set(name, paintOf(c, `style.colors.${name}`));
  return out;
}

function parseStyle(v: unknown): Style {
  const base: Style = { palette: 'pastel', lineWidth: 1.4, fontSize: 12, font: null, fontWeight: 500, bitWidth: 26, rowHeight: 46, rowFixed: false, laneGap: 22, bitTicks: true, fill: 'tint' };
  if (v === undefined) return base;
  if (!isObj(v)) throw fail('style must be a set of settings (palette, colors, line-width, ...).', 'style');
  only(v, keyNames('style'), 'style');
  return {
    palette: v.palette === undefined ? base.palette : oneOf(v.palette, PALETTES, 'style.palette'),
    lineWidth: v['line-width'] === undefined ? base.lineWidth : numberIn(v['line-width'], 1, 4, 'style.line-width'),
    fontSize: v['font-size'] === undefined ? base.fontSize : numberIn(v['font-size'], 8, 24, 'style.font-size'),
    font: v.font === undefined ? null : fontFamily(v.font),
    fontWeight: v['font-weight'] === undefined ? base.fontWeight : fontWeight(v['font-weight']),
    bitWidth: v['bit-width'] === undefined ? base.bitWidth : numberIn(v['bit-width'], 14, 80, 'style.bit-width'),
    rowHeight: v['row-height'] === undefined ? base.rowHeight : numberIn(v['row-height'], 28, 120, 'style.row-height'),
    rowFixed: v['row-height'] !== undefined,
    laneGap: v['lane-gap'] === undefined ? base.laneGap : numberIn(v['lane-gap'], 8, 80, 'style.lane-gap'),
    bitTicks: v['bit-ticks'] === undefined ? base.bitTicks : flag(v['bit-ticks'], 'style.bit-ticks'),
    fill: v.fill === undefined ? base.fill : oneOf(v.fill, FILLS, 'style.fill'),
  };
}

/** Reads the YAML inside a ```register block. Throws RegisterError for anything an author can fix. */
export function parseRegister(source: string): Register {
  if (source.length > LIMITS.bytes) throw new TimelineError(`The register diagram is larger than ${LIMITS.bytes / 1024} KB.`);
  const doc = parseDocument(source, { version: '1.2', schema: 'core', uniqueKeys: true });
  if (doc.errors.length) {
    const e = doc.errors[0]!;
    throw new TimelineError(e.message.split('\n')[0]!, e.linePos?.[0]?.line);
  }
  let raw: unknown;
  try { raw = doc.toJS({ maxAliasCount: 0 }); } catch { throw new TimelineError('YAML aliases (&, *) are not allowed in a register diagram.'); }
  try {
    return buildRegister(raw);
  } catch (e) {
    if (e instanceof TimelineError && e.path && e.line === undefined) locate(doc, source, e);
    throw e;
  }
}

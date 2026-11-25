import { parseDocument } from 'yaml';
import { TimelineError, fail, isObj, locate, only, text } from '../timeline/spec.ts';
import { buildRegister, parseColors, resolveTypes, valueDigits } from '../register/spec.ts';
import type { Register } from '../register/spec.ts';
import { keyNames } from './vocab.ts';

// A register map's mistakes are reported the same way as a timeline's: the same error, found in the source the same way.
export { TimelineError as RegmapError } from '../timeline/spec.ts';

export const LIMITS = { bytes: 128 * 1024, registers: 256, width: 512 };

export interface RegEntry {
  name: string;
  offset: bigint;
  width: number;
  access: string;
  /** The value after reset, or null when it is not known. */
  reset: bigint | null;
  desc: string;
  /** The drawing of the fields, or null for a register that is only a row of the table. */
  register: Register | null;
  /** A short token for the register's anchor: its name, lower-cased. */
  slug: string;
}

export interface Regmap {
  title: string;
  base: bigint | null;
  width: number;
  registers: RegEntry[];
  diagrams: boolean;
  /** How many hex digits an address needs, so every address is written the same width. */
  digits: number;
  /** Things that are probably not what the author meant. `lore check` reports them as warnings. */
  warnings: string[];
}

const MAX_ADDRESS = (1n << 128n) - 1n;

/** An address: a whole number, or text like 0x1000_0010 (YAML does not allow the underscores in a number). */
function address(v: unknown, where: string): bigint {
  let n: bigint | null = null;
  if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) n = BigInt(v);
  else if (typeof v === 'string' && /^(0[xX][0-9a-fA-F_]+|\d[\d_]*)$/.test(v.trim()) && !/^_|_$/.test(v.trim())) n = BigInt(v.trim().replace(/_/g, ''));
  if (n === null || n > MAX_ADDRESS) throw fail(`${where} must be a whole number such as 0x010. Write one larger than 9007199254740991 as text, like "0x1000_0010".`, where);
  return n;
}

function build(raw: unknown): Regmap {
  if (!isObj(raw)) throw fail('A register map is a set of settings: title, base, registers, and so on.', 'the map');
  only(raw, keyNames('top'), 'the map');
  if (!Array.isArray(raw.registers) || raw.registers.length === 0) throw fail('A register map needs "registers": a list with at least one register.', 'registers');
  if (raw.registers.length > LIMITS.registers) throw fail(`A register map can have at most ${LIMITS.registers} registers.`, 'registers');
  const width = raw.width === undefined ? 32 : (typeof raw.width === 'number' && Number.isInteger(raw.width) && raw.width >= 1 && raw.width <= LIMITS.width ? raw.width : (() => { throw fail(`width must be a whole number from 1 to ${LIMITS.width}.`, 'width'); })());
  const base = raw.base === undefined ? null : address(raw.base, 'base');
  let diagrams = true;
  if (raw.diagrams !== undefined) { if (typeof raw.diagrams !== 'boolean') throw fail('diagrams must be true or false.', 'diagrams'); diagrams = raw.diagrams; }

  // A type is one colour across the whole map, so the types are worked out here, from every register, and handed to each.
  const typeNames: string[] = [];
  raw.registers.forEach((r, i) => {
    if (!isObj(r) || !Array.isArray(r.fields)) return;
    r.fields.forEach((f, k) => { if (isObj(f) && f.type !== undefined) { const t = text(f.type, `registers[${i}].fields[${k}].type`, 60); if (!typeNames.includes(t)) typeNames.push(t); } });
  });
  const types = resolveTypes(typeNames, parseColors(isObj(raw.style) ? raw.style.colors : undefined));

  const warnings: string[] = [];
  const names = new Set<string>();
  const registers: RegEntry[] = raw.registers.map((r, i) => {
    const at = `registers[${i}]`;
    if (!isObj(r)) throw fail(`${at} must be a set of settings (name, offset, fields, ...).`, at);
    only(r, keyNames('register'), at);
    if (r.name === undefined) throw fail(`${at} needs a "name".`, at);
    if (r.offset === undefined) throw fail(`${at} needs an "offset": where the register is.`, at);
    const name = text(r.name, `${at}.name`, 60);
    if (names.has(name)) throw fail(`${at}.name: the register ${name} is listed twice.`, `${at}.name`);
    names.add(name);
    const w = r.width === undefined ? width : (typeof r.width === 'number' && Number.isInteger(r.width) && r.width >= 1 && r.width <= LIMITS.width ? r.width : (() => { throw fail(`${at}.width must be a whole number from 1 to ${LIMITS.width}.`, `${at}.width`); })());
    const offset = address(r.offset, `${at}.offset`);

    let register: Register | null = null;
    if (r.fields !== undefined) {
      try {
        register = buildRegister({ bits: w, fields: r.fields, numbers: raw.numbers, style: raw.style }, types);
      } catch (e) {
        // The error says `fields[2].bits`; here that field is `registers[1].fields[2].bits`.
        if (e instanceof TimelineError && e.path) e.path = ['registers', i, ...e.path];
        throw e;
      }
    }
    const access = r.access !== undefined ? text(r.access, `${at}.access`, 30)
      : register && new Set(register.fields.filter(f => !f.reserved).map(f => f.access)).size === 1 ? register.fields.find(f => !f.reserved)!.access : '';
    let reset: bigint | null = null;
    if (r.reset !== undefined) reset = BigInt(`0b${valueDigits(r.reset, w, `${at}.reset`)}`);
    else if (register) {
      // Known when every named field has a reset; a reserved field is zero.
      const named = register.fields.filter(f => !f.reserved);
      if (named.length && named.every(f => f.value !== null)) {
        reset = register.fields.reduce((acc, f) => (f.value === null ? acc : acc | (BigInt(`0b${f.value}`) << BigInt(f.lo))), 0n);
      }
    }
    return { name, offset, width: w, access, reset, desc: r.desc === undefined ? '' : text(r.desc, `${at}.desc`, 400), register, slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'register' };
  });

  // Two registers cannot share addresses: each takes width/8 bytes (rounded up) from its offset.
  const span = (r: RegEntry) => BigInt(Math.ceil(r.width / 8));
  const order = registers.map((r, i) => ({ r, i })).sort((a, b) => (a.r.offset < b.r.offset ? -1 : a.r.offset > b.r.offset ? 1 : 0));
  for (let k = 1; k < order.length; k++) {
    const prev = order[k - 1]!, cur = order[k]!;
    if (cur.r.offset < prev.r.offset + span(prev.r)) throw fail(`registers[${cur.i}].offset: ${cur.r.name} overlaps ${prev.r.name}, which takes ${span(prev.r)} bytes from ${hex(prev.r.offset)}.`, `registers[${cur.i}].offset`);
  }
  for (const r of registers) if (r.offset % span(r) !== 0n) warnings.push(`${r.name} is at ${hex(r.offset)}, which is not a multiple of its size (${span(r)} bytes).`);

  const top = registers.reduce((m, r) => (r.offset > m ? r.offset : m), 0n) + (base ?? 0n);
  return { title: raw.title === undefined ? '' : text(raw.title, 'title', 160), base, width, registers, diagrams, digits: Math.max(3, top.toString(16).length), warnings };
}

export const hex = (n: bigint, digits = 1) => `0x${n.toString(16).toUpperCase().padStart(digits, '0')}`;

/** Reads the YAML inside a ```regmap block. Throws RegmapError for anything an author can fix. */
export function parseRegmap(source: string): Regmap {
  if (source.length > LIMITS.bytes) throw new TimelineError(`The register map is larger than ${LIMITS.bytes / 1024} KB.`);
  const doc = parseDocument(source, { version: '1.2', schema: 'core', uniqueKeys: true });
  if (doc.errors.length) {
    const e = doc.errors[0]!;
    throw new TimelineError(e.message.split('\n')[0]!, e.linePos?.[0]?.line);
  }
  let raw: unknown;
  try { raw = doc.toJS({ maxAliasCount: 0 }); } catch { throw new TimelineError('YAML aliases (&, *) are not allowed in a register map.'); }
  try {
    return build(raw);
  } catch (e) {
    if (e instanceof TimelineError && e.path && e.line === undefined) locate(doc, source, e);
    throw e;
  }
}

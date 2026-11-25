import { parse } from 'yaml';
import { parseRegister } from './spec.ts';
import { PALETTE_NAMES } from './vocab.ts';
import type { Converted } from '../timing/wavedrom.ts';

export type { Converted } from '../timing/wavedrom.ts';

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const q = (s: string) => JSON.stringify(s);
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Reads a WaveDrom register diagram ("bitfield"): the list of fields the bitfield tool takes, or the `{ reg: [...], config: {...} }`
 * object WaveJSON uses, in JSON or the looser JavaScript notation (YAML reads that too). Writes the `register` block that says the
 * same. Only what a register diagram can say is carried across; the rest is reported.
 */
export function convertBitfield(source: string): Converted {
  const warnings: string[] = [];
  const warn = (m: string) => { if (!warnings.includes(m)) warnings.push(m); };
  let raw: unknown;
  try { raw = parse(source, { maxAliasCount: 0 }); } catch (e) { throw new Error(`This is not WaveDrom register JSON: ${(e as Error).message.split('\n')[0]}`); }

  let list: unknown;
  let config: Obj = {};
  if (Array.isArray(raw)) list = raw;
  else if (isObj(raw) && raw.reg !== undefined) {
    list = raw.reg;
    if (isObj(raw.config)) config = raw.config;
    for (const k of Object.keys(raw)) if (!['reg', 'config'].includes(k)) warn(`"${k}" is not carried across.`);
  } else if (isObj(raw) && raw.signal !== undefined) throw new Error('This is a WaveDrom timing diagram ("signal"). Use lore import-wavedrom for it.');
  else throw new Error('A WaveDrom register diagram is a list of fields, or an object with a "reg" list.');
  if (!Array.isArray(list)) throw new Error('"reg" must be a list of fields.');

  const out: string[] = [];
  let sum = 0;
  list.forEach((f, i) => {
    if (!isObj(f)) { warn('An entry that is not a field was left out.'); return; }
    const bits = f.bits;
    if (typeof bits !== 'number' || !Number.isInteger(bits) || bits < 1) { warn(`Field ${i + 1}${typeof f.name === 'string' ? ` ("${f.name}")` : ''} has no usable "bits" and was left out.`); return; }
    const parts: string[] = [];
    const name = f.name === undefined || f.name === null ? '' : String(f.name);
    if (name.trim()) parts.push(`name: ${q(name)}`);
    parts.push(`bits: ${bits}`);
    // `attr` may be text, a number (the value of the field, drawn as bits) or a list of either.
    const attrs = Array.isArray(f.attr) ? f.attr : f.attr === undefined ? [] : [f.attr];
    const lines = attrs.filter(a => typeof a !== 'number').map(String).filter(a => a.trim());
    const nums = attrs.filter((a): a is number => typeof a === 'number');
    if (lines.length === 1) parts.push(`attr: ${q(lines[0]!)}`);
    else if (lines.length > 1) parts.push(`attr: [${lines.map(q).join(', ')}]`);
    if (nums.length) {
      if (nums.length > 1) warn('Only the first number in "attr" is kept, as the value of its field.');
      const n = nums[0]!;
      if (Number.isSafeInteger(n) && n >= 0 && n < 2 ** Math.min(bits, 52)) parts.push(`value: ${n}`);
      else warn(`The value ${n} does not fit the field and was left out.`);
    }
    // WaveDrom colours a field by a type number (2 to 7 in its default skin); here those become palette colours.
    if (typeof f.type === 'number') {
      if (f.type >= 2) parts.push(`color: ${PALETTE_NAMES[(f.type - 2) % PALETTE_NAMES.length]}`);
    } else if (typeof f.type === 'string' && f.type.trim()) parts.push(`type: ${q(f.type)}`);
    if (f.rotate !== undefined) { if (f.rotate === 0) parts.push('rotate: never'); else warn('"rotate" is carried across only as "never" for 0: other angles are chosen automatically.'); }
    for (const k of Object.keys(f)) if (!['name', 'bits', 'attr', 'type', 'rotate'].includes(k)) warn(`The field setting "${k}" is not carried across.`);
    sum += bits;
    out.push(`  - { ${parts.join(', ')} }`);
  });
  if (!out.length) throw new Error('This diagram has no fields with a usable "bits".');

  const head: string[] = [];
  const bitsTotal = typeof config.bits === 'number' ? config.bits : undefined;
  if (bitsTotal !== undefined) {
    if (Number.isInteger(bitsTotal) && bitsTotal >= sum) head.push(`bits: ${bitsTotal}`);
    else warn(`config.bits (${bitsTotal}) is less than the fields add up to (${sum}) and was left out.`);
  }
  const total = bitsTotal !== undefined && Number.isInteger(bitsTotal) && bitsTotal >= sum ? bitsTotal : sum;
  if (typeof config.lanes === 'number' && Number.isInteger(config.lanes) && config.lanes >= 1) head.push(`lanes: ${config.lanes}`);
  if (config.hflip === true) head.push('direction: lsb-left');
  if (config.vflip === true) head.push('lane-order: lsb-top');
  const style: string[] = [];
  if (typeof config.fontsize === 'number') style.push(`font-size: ${clamp(Math.round(config.fontsize * 0.86), 8, 24)}`);
  if (typeof config.fontfamily === 'string' && /^[\w ,.'"-]+$/.test(config.fontfamily)) style.push(`font: ${q(config.fontfamily)}`);
  if (typeof config.fontweight === 'string' || typeof config.fontweight === 'number') {
    const w = config.fontweight === 'bold' ? 700 : config.fontweight === 'normal' ? 400 : Number(config.fontweight);
    if ([400, 500, 600, 700].includes(w)) style.push(`font-weight: ${w}`);
  }
  if (typeof config.hspace === 'number') {
    const lanes = typeof config.lanes === 'number' && config.lanes >= 1 ? config.lanes : 1;
    style.push(`bit-width: ${clamp(Math.round(config.hspace / (total / lanes)), 14, 80)}`);
  }
  // WaveDrom's vspace is the height of a lane at its default of 80; ours is the height of a field at its default of 46.
  if (typeof config.vspace === 'number') style.push(`row-height: ${clamp(Math.round(config.vspace * 46 / 80), 28, 120)}`);
  if (config.compact === true) style.push('lane-gap: 8');
  for (const k of Object.keys(config)) if (!['bits', 'lanes', 'hflip', 'vflip', 'vspace', 'compact', 'fontsize', 'fontfamily', 'fontweight', 'hspace'].includes(k)) warn(`"config.${k}" is not carried across.`);
  if (style.length) head.push(`style: { ${style.join(', ')} }`);

  const yaml = [...head, 'fields:', ...out].join('\n') + '\n';
  // The result must be a register diagram that reads: if it does not, say so rather than hand over something that fails later.
  try { parseRegister(yaml); } catch (e) { warn(`The result does not read as a register diagram yet: ${(e as Error).message}`); }
  return { yaml, warnings };
}

import { parseDocument } from 'yaml';
import { TimelineError, fail, isObj, locate, oneOf, only, text } from '../timeline/spec.ts';
import { attrLines, fontFamily, fontWeight, numberIn, paintOf, parseColors, resolveTypes, token, wholeIn } from '../register/spec.ts';
import type { Paint } from '../timing/spec.ts';
import { FILLS, GATES, KINDS, PALETTES, keyNames } from './vocab.ts';
import type { Kind, PaletteName } from './vocab.ts';
import { pinsOf, type Pin } from './pins.ts';

// A diagram's mistakes are reported the same way as a timeline's: the same error, found in the source the same way.
export { TimelineError as LogicError } from '../timeline/spec.ts';
export type { Paint } from '../timing/spec.ts';

export const LIMITS = { bytes: 64 * 1024, parts: 80, wires: 240, label: 60, notes: 4, pins: 16 };

export interface Part {
  id: string;
  kind: Kind;
  /** The label. Empty when none was given. */
  name: string;
  /** Bits in the signal the part drives; 1 for a single wire. */
  width: number;
  pins: Pin[];
  type: string | null;
  paint: Paint | null;
  notes: string[];
  /** The module frame this part is in, or null. */
  parent: string | null;
  /** True for a module frame. */
  container: boolean;
  /** `d` of a port: which way the signal goes. */
  dir: 'in' | 'out' | null;
  /** Gate inputs that came without a pin name may take whichever pin suits the drawing: the order of the wires then follows the layout. */
  swappable: boolean;
}

/** One wire from an output pin to an input pin. A pin that was not named is `null` here and is chosen when the diagram is drawn. */
export interface Wire {
  from: { part: string; pin: string };
  to: { part: string; pin: string | null };
  label: string;
  width: number;
  paint: Paint | null;
}

export interface Style {
  palette: PaletteName;
  lineWidth: number;
  wireWidth: number;
  fontSize: number;
  font: string | null;
  fontWeight: number;
  scale: number;
  nodeGap: number;
  rankGap: number;
  fill: (typeof FILLS)[number];
}

export interface Logic {
  title: string;
  id: string;
  parts: Part[];
  wires: Wire[];
  style: Style;
  types: Array<{ name: string; paint: Paint }>;
  warnings: string[];
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const ARROW = /^(.*?)\s+->\s+(.*?)(?:\s*:\s*(.*))?$/;

function parseStyle(v: unknown): Style {
  const base: Style = { palette: 'pastel', lineWidth: 1.4, wireWidth: 1.2, fontSize: 12, font: null, fontWeight: 500, scale: 1, nodeGap: 28, rankGap: 80, fill: 'tint' };
  if (v === undefined) return base;
  if (!isObj(v)) throw fail('style must be a set of settings (palette, colors, line-width, ...).', 'style');
  only(v, keyNames('style'), 'style');
  return {
    palette: v.palette === undefined ? base.palette : oneOf(v.palette, PALETTES, 'style.palette'),
    lineWidth: v['line-width'] === undefined ? base.lineWidth : numberIn(v['line-width'], 1, 4, 'style.line-width'),
    wireWidth: v['wire-width'] === undefined ? base.wireWidth : numberIn(v['wire-width'], 1, 4, 'style.wire-width'),
    fontSize: v['font-size'] === undefined ? base.fontSize : numberIn(v['font-size'], 8, 24, 'style.font-size'),
    font: v.font === undefined ? null : fontFamily(v.font),
    fontWeight: v['font-weight'] === undefined ? base.fontWeight : fontWeight(v['font-weight']),
    scale: v.scale === undefined ? base.scale : numberIn(v.scale, 0.6, 2, 'style.scale'),
    nodeGap: v['node-gap'] === undefined ? base.nodeGap : numberIn(v['node-gap'], 8, 120, 'style.node-gap'),
    rankGap: v['rank-gap'] === undefined ? base.rankGap : numberIn(v['rank-gap'], 32, 240, 'style.rank-gap'),
    fill: v.fill === undefined ? base.fill : oneOf(v.fill, FILLS, 'style.fill'),
  };
}

export function parseLogic(source: string): Logic {
  if (source.length > LIMITS.bytes) throw new TimelineError(`The diagram is larger than ${LIMITS.bytes / 1024} KB.`);
  const doc = parseDocument(source, { version: '1.2', schema: 'core', uniqueKeys: true });
  if (doc.errors.length) {
    const e = doc.errors[0]!;
    throw new TimelineError(e.message.split('\n')[0]!, e.linePos?.[0]?.line);
  }
  let raw: unknown;
  try { raw = doc.toJS({ maxAliasCount: 0 }); } catch { throw new TimelineError('YAML aliases (&, *) are not allowed in a diagram.'); }
  try {
    return build(raw);
  } catch (e) {
    if (e instanceof TimelineError && e.path && e.line === undefined) locate(doc, source, e);
    throw e;
  }
}

const flagOf = (v: unknown, where: string): boolean => {
  if (v === undefined || v === false) return false;
  if (v === true) return true;
  throw fail(`${where} must be true or false.`, where);
};

function pinNames(v: unknown, where: string): string[] {
  if (!Array.isArray(v) || v.length > LIMITS.pins) throw fail(`${where} must be a list of pin names (at most ${LIMITS.pins}).`, where);
  const names = v.map((x, i) => text(x, `${where}[${i}]`, 20));
  if (new Set(names).size !== names.length) throw fail(`${where} names a pin twice.`, where);
  return names;
}

function build(raw: unknown): Logic {
  if (!isObj(raw)) throw fail('A logic diagram is a set of settings: title, parts, wires, and so on.', 'the diagram');
  only(raw, keyNames('top'), 'the diagram');
  const style = parseStyle(raw.style);
  const colors = parseColors(isObj(raw.style) ? raw.style.colors : undefined);
  const list = raw.parts;
  if (!Array.isArray(list) || list.length === 0) throw fail('A logic diagram needs "parts": a list with at least one.', 'parts');
  if (list.length > LIMITS.parts) throw fail(`A logic diagram can have at most ${LIMITS.parts} parts.`, 'parts');

  const typeNames: string[] = [];
  list.forEach((n, i) => { if (isObj(n) && n.type !== undefined) { const t = text(n.type, `parts[${i}].type`, 60); if (!typeNames.includes(t)) typeNames.push(t); } });
  const types = resolveTypes(typeNames, colors);

  interface Pending { part: Part; contains: unknown[] | null; at: string }
  const pending: Pending[] = list.map((n, i) => {
    const at = `parts[${i}]`;
    if (!isObj(n)) throw fail(`${at} must be a set of settings (kind, name, ...).`, at);
    only(n, keyNames('part'), at);
    if (n.kind === undefined) throw fail(`${at} needs a "kind": ${KINDS.join(', ')}.`, at);
    const kind = oneOf(n.kind, KINDS, `${at}.kind`);
    const isGate = (GATES as readonly string[]).includes(kind);
    const sized = (key: 'inputs' | 'outputs'): number | undefined => (n[key] === undefined ? undefined : wholeIn(n[key], 2, 8, `${at}.${key}`));
    const shape = { kind } as Parameters<typeof pinsOf>[0];
    if (isGate || kind === 'mux') { if (n.inputs !== undefined) shape.inputs = sized('inputs')!; }
    else if (kind === 'block') {
      if (n.inputs !== undefined) shape.inputs = pinNames(n.inputs, `${at}.inputs`);
      if (n.outputs !== undefined) shape.outputs = pinNames(n.outputs, `${at}.outputs`);
      if (n.top !== undefined) shape.top = pinNames(n.top, `${at}.top`);
      if (n.bottom !== undefined) shape.bottom = pinNames(n.bottom, `${at}.bottom`);
    } else if (kind === 'demux') { if (n.outputs !== undefined) shape.outputs = sized('outputs')!; }
    else if (n.inputs !== undefined || n.outputs !== undefined) throw fail(`${at}: a ${kind} has fixed pins, so it takes no inputs or outputs setting.`, `${at}.${n.inputs !== undefined ? 'inputs' : 'outputs'}`);
    for (const k of ['top', 'bottom'] as const) if (kind !== 'block' && n[k] !== undefined) throw fail(`${at}.${k} is for a block.`, `${at}.${k}`);
    if (n.dir !== undefined) { if (kind !== 'port') throw fail(`${at}.dir is for a port.`, `${at}.dir`); shape.dir = oneOf(n.dir, ['in', 'out'] as const, `${at}.dir`); }
    for (const [k, allowed] of [['reset', ['dff']], ['qn', ['dff']], ['enable', ['dff', 'rom']], ['flags', ['alu']]] as const) {
      if (n[k] !== undefined) { if (!(allowed as readonly string[]).includes(kind)) throw fail(`${at}.${k} is for ${allowed.join(' or ')}.`, `${at}.${k}`); shape[k] = flagOf(n[k], `${at}.${k}`); }
    }
    let contains: unknown[] | null = null;
    if (n.contains !== undefined) {
      if (kind !== 'module') throw fail(`${at}.contains is for a module.`, `${at}.contains`);
      if (!Array.isArray(n.contains) || n.contains.length === 0) throw fail(`${at}.contains must be a list of the parts inside this module.`, `${at}.contains`);
      contains = n.contains;
    }
    if (kind === 'module' && contains === null) throw fail(`${at}: a module needs "contains", the parts inside it.`, at);
    const type = n.type === undefined ? null : String(n.type).trim();
    let paint: Paint | null = null;
    if (n.color !== undefined) paint = paintOf(n.color, `${at}.color`);
    else if (type !== null) paint = types.find(t => t.name === type)!.paint;
    const notes = attrLines(n.note, `${at}.note`);
    if (notes.length > LIMITS.notes) throw fail(`${at}.note can have at most ${LIMITS.notes} lines.`, `${at}.note`);
    return {
      at, contains,
      part: {
        id: n.id === undefined ? '' : token(n.id, `${at}.id`),
        kind, name: n.name === undefined ? '' : text(n.name, `${at}.name`, LIMITS.label),
        width: n.width === undefined ? 1 : wholeIn(n.width, 1, 512, `${at}.width`),
        pins: pinsOf(shape), type, paint, notes, parent: null, container: kind === 'module',
        dir: kind === 'port' ? (shape.dir ?? 'in') : null, swappable: false,
      },
    };
  });

  // Ids: the one given, else the name made into a token, else the kind with a number.
  const used = new Set<string>();
  for (const p of pending) if (p.part.id) { if (used.has(p.part.id)) throw fail(`${p.at}.id: the id "${p.part.id}" is used twice.`, `${p.at}.id`); used.add(p.part.id); }
  const counts = new Map<string, number>();
  for (const p of pending) {
    if (p.part.id) continue;
    const base = slug(p.part.name) || p.part.kind;
    let id = base, k = 2;
    if (!slug(p.part.name)) { k = (counts.get(base) ?? 0) + 1; id = `${base}${k}`; counts.set(base, k); }
    while (used.has(id)) id = `${base}-${k++}`;
    used.add(id); p.part.id = id;
  }

  const byId = new Map(pending.map(p => [p.part.id, p]));
  const find = (ref: string, where: string): Pending => {
    const key = ref.trim();
    const direct = byId.get(key);
    if (direct) return direct;
    const named = pending.filter(p => p.part.name === key);
    if (named.length === 1) return named[0]!;
    if (named.length > 1) throw fail(`${where}: more than one part is called "${key}". Give each an id and use that.`, where);
    throw fail(`${where}: there is no part "${key}". Use a name or id: ${pending.map(p => p.part.id).slice(0, 12).join(', ')}.`, where);
  };

  for (const p of pending) {
    if (!p.contains) continue;
    p.contains.forEach((ref, k) => {
      const where = `${p.at}.contains[${k}]`;
      if (typeof ref !== 'string' && typeof ref !== 'number') throw fail(`${where} must name a part.`, where);
      const child = find(String(ref), where);
      if (child === p) throw fail(`${where}: a module cannot contain itself.`, where);
      if (child.part.parent !== null) throw fail(`${where}: ${child.part.name || child.part.id} is already inside another module.`, where);
      child.part.parent = p.part.id;
    });
  }
  for (const p of pending) {
    const seen = new Set<string>();
    for (let cur: Pending | undefined = p; cur; cur = cur.part.parent ? byId.get(cur.part.parent) : undefined) {
      if (seen.has(cur.part.id)) throw fail(`${p.at}: ${p.part.name || p.part.id} ends up inside itself.`, `${p.at}.contains`);
      seen.add(cur.part.id);
    }
  }

  // The wires.
  const rawWires = raw.wires ?? [];
  if (!Array.isArray(rawWires)) throw fail('wires must be a list.', 'wires');
  if (rawWires.length > LIMITS.wires) throw fail(`A logic diagram can have at most ${LIMITS.wires} wires.`, 'wires');
  const wires: Wire[] = [];
  const driven = new Map<string, string>();                 // "part.pin" -> what drives it, for a pin that was named
  const loose = new Map<string, number>();                  // part -> how many wires wait for a free input
  rawWires.forEach((item, i) => {
    const at = `wires[${i}]`;
    let e: unknown = item;
    // `- a -> b: label` without quotes is read by YAML as a map with one key ("a -> b") and the label as its value: the same thing.
    if (isObj(e) && Object.keys(e).length === 1 && ARROW.test(Object.keys(e)[0]!.trim())) {
      const [[key, value]] = Object.entries(e) as [[string, unknown]];
      e = `${key}: ${value === null || value === undefined ? '' : String(value)}`;
    }
    let from: string, to: string, label = '', width: number | null = null, paint: Paint | null = null;
    if (typeof e === 'string') {
      const m = ARROW.exec(e.trim());
      if (!m) throw fail(`${at} is not a wire. Write it like: a -> g1.a, or g1.y -> out: sum (a space each side of the arrow).`, at);
      from = m[1]!; to = m[2]!; label = (m[3] ?? '').trim();
    } else if (isObj(e)) {
      only(e, keyNames('wire'), at);
      if (e.from === undefined || e.to === undefined) throw fail(`${at} needs "from" and "to".`, at);
      from = String(e.from); to = String(e.to);
      if (e.label !== undefined) label = text(e.label, `${at}.label`, LIMITS.label);
      if (e.width !== undefined) width = wholeIn(e.width, 1, 512, `${at}.width`);
      if (e.color !== undefined) paint = paintOf(e.color, `${at}.color`);
    } else throw fail(`${at} must be some text like "a -> b", or a set of settings (from, to, label).`, at);

    const split = (ref: string, where: string): { p: Pending; pin: string | null } => {
      const dot = ref.trim().lastIndexOf('.');
      // A dot that belongs to a name is possible ("v1.2"), so the whole text is tried as a part first.
      const whole = pending.find(p => p.part.id === ref.trim() || p.part.name === ref.trim());
      if (whole || dot < 0) return { p: find(ref, where), pin: null };
      return { p: find(ref.trim().slice(0, dot), where), pin: ref.trim().slice(dot + 1).trim() };
    };
    const source = split(from, `${at}.from`);
    if (source.p.part.container) throw fail(`${at}.from: ${source.p.part.name || source.p.part.id} is a module frame. Wire to a part inside it.`, `${at}.from`);
    const outs = source.p.part.pins.filter(x => x.dir === 'out');
    let fromPin = source.pin;
    if (fromPin === null) {
      if (outs.length !== 1) throw fail(`${at}.from: ${source.p.part.name || source.p.part.id} has ${outs.length ? 'more than one output' : 'no output'}${outs.length ? `: say which (${outs.map(o => o.name).join(', ')})` : ''}.`, `${at}.from`);
      fromPin = outs[0]!.name;
    } else if (!outs.some(o => o.name === fromPin)) {
      const ins = source.p.part.pins.some(x => x.name === fromPin && x.dir === 'in');
      throw fail(`${at}.from: ${source.p.part.name || source.p.part.id} has no output pin "${fromPin}"${ins ? ' (that is an input)' : ''}. Its outputs: ${outs.map(o => o.name).join(', ') || 'none'}.`, `${at}.from`);
    }
    // A status flag is one bit, whatever the width of the data beside it.
    const w = width ?? (['zero', 'carry', 'full', 'empty'].includes(fromPin) ? 1 : source.p.part.width);
    for (const [k, target] of to.split(',').entries()) {
      if (!target.trim()) throw fail(`${at}.to has an empty place after a comma.`, `${at}.to`);
      const t = split(target, `${at}.to`);
      if (t.p.part.container) throw fail(`${at}.to: ${t.p.part.name || t.p.part.id} is a module frame. Wire to a part inside it.`, `${at}.to`);
      const ins = t.p.part.pins.filter(x => x.dir === 'in');
      if (t.pin !== null) {
        if (!ins.some(x => x.name === t.pin)) {
          const out = t.p.part.pins.some(x => x.name === t.pin && x.dir === 'out');
          throw fail(`${at}.to: ${t.p.part.name || t.p.part.id} has no input pin "${t.pin}"${out ? ' (that is an output)' : ''}. Its inputs: ${ins.map(x => x.name).join(', ') || 'none'}.`, `${at}.to`);
        }
        const key = `${t.p.part.id}.${t.pin}`;
        if (driven.has(key)) throw fail(`${at}.to: ${key} is already driven by ${driven.get(key)}. A pin takes one wire.`, `${at}.to`);
        driven.set(key, `${source.p.part.id}.${fromPin}`);
      } else {
        if (ins.length === 0) throw fail(`${at}.to: ${t.p.part.name || t.p.part.id} has no inputs.`, `${at}.to`);
        loose.set(t.p.part.id, (loose.get(t.p.part.id) ?? 0) + 1);
      }
      wires.push({ from: { part: source.p.part.id, pin: fromPin }, to: { part: t.p.part.id, pin: t.pin }, label: k === 0 ? label : '', width: w, paint });
    }
  });

  // A part whose inputs come without pin names takes the pins that are free, in order. A gate's inputs are interchangeable, so the
  // drawing may reorder them to keep wires from crossing; the pins of anything else are filled in the order the wires are written.
  for (const [id, wanted] of loose) {
    const p = byId.get(id)!.part;
    const free = p.pins.filter(x => x.dir === 'in' && !driven.has(`${id}.${x.name}`));
    if (wanted > free.length) throw fail(`${p.name || p.id} has ${wanted} wires waiting for an input but only ${free.length} free. Name the pins, or add inputs.`, 'wires');
    if ((GATES as readonly string[]).includes(p.kind)) p.swappable = true;
    let next = 0;
    for (const w of wires) if (w.to.part === id && w.to.pin === null) { w.to.pin = free[next++]!.name; driven.set(`${id}.${w.to.pin}`, `${w.from.part}.${w.from.pin}`); }
  }

  const warnings: string[] = [];
  const floating: string[] = [];
  for (const p of pending) {
    if (p.part.container || p.part.kind === 'block') continue;
    for (const x of p.part.pins) if (x.dir === 'in' && !driven.has(`${p.part.id}.${x.name}`)) floating.push(`${p.part.name || p.part.id}.${x.name}`);
  }
  if (floating.length) warnings.push(`${floating.length === 1 ? 'An input is' : 'Inputs are'} not connected: ${floating.slice(0, 6).join(', ')}${floating.length > 6 ? ', ...' : ''}.`);

  return {
    title: raw.title === undefined ? '' : text(raw.title, 'title', 160),
    id: raw.id === undefined ? '' : token(raw.id, 'id'),
    parts: pending.map(p => p.part), wires, style, types, warnings,
  };
}

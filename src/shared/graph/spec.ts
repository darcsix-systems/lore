import { parseDocument } from 'yaml';
import { TimelineError, fail, isObj, locate, oneOf, only, text } from '../timeline/spec.ts';
import { attrLines, fontFamily, fontWeight, numberIn, paintOf, parseColors, resolveTypes, token } from '../register/spec.ts';
import type { Paint } from '../timing/spec.ts';
import { DIRECTIONS, EDGE_KINDS, FILLS, PALETTES, keyNames } from './vocab.ts';
import type { Flavour, PaletteName } from './vocab.ts';

// A diagram's mistakes are reported the same way as a timeline's: the same error, found in the source the same way.
export { TimelineError as GraphError } from '../timeline/spec.ts';
export type { Paint } from '../timing/spec.ts';
export type { Flavour } from './vocab.ts';

export const LIMITS = { bytes: 64 * 1024, nodes: 80, edges: 200, label: 80, notes: 6 };

/** A box (block or state), a start or end marker of a state machine, or a frame around other boxes. */
export interface Node {
  /** The token links use. Unique. */
  id: string;
  name: string;
  /** `box` is a block or a state; `initial` and `final` are the dot and the ringed dot of a state machine. */
  shape: 'box' | 'initial' | 'final';
  type: string | null;
  paint: Paint | null;
  notes: string[];
  /** The frame this box is in, or null. */
  parent: string | null;
  /** True for a frame: it has boxes inside. */
  container: boolean;
}

export interface Edge {
  from: string;
  to: string;
  label: string;
  kind: (typeof EDGE_KINDS)[number];
  paint: Paint | null;
}

export interface Style {
  palette: PaletteName;
  lineWidth: number;
  arrowWidth: number;
  fontSize: number;
  font: string | null;
  fontWeight: number;
  nodeGap: number;
  rankGap: number;
  fill: (typeof FILLS)[number];
}

export interface Graph {
  flavour: Flavour;
  title: string;
  id: string;
  direction: (typeof DIRECTIONS)[number];
  nodes: Node[];
  edges: Edge[];
  style: Style;
  types: Array<{ name: string; paint: Paint }>;
  warnings: string[];
}

const START = '[*]';
const isStart = (ref: unknown) => typeof ref === 'string' && (ref.trim() === START || ref.trim() === '(*)');
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function parseStyle(v: unknown): Style {
  const base: Style = { palette: 'pastel', lineWidth: 1.4, arrowWidth: 1.2, fontSize: 12, font: null, fontWeight: 500, nodeGap: 44, rankGap: 72, fill: 'tint' };
  if (v === undefined) return base;
  if (!isObj(v)) throw fail('style must be a set of settings (palette, colors, line-width, ...).', 'style');
  return {
    palette: v.palette === undefined ? base.palette : oneOf(v.palette, PALETTES, 'style.palette'),
    lineWidth: v['line-width'] === undefined ? base.lineWidth : numberIn(v['line-width'], 1, 4, 'style.line-width'),
    arrowWidth: v['arrow-width'] === undefined ? base.arrowWidth : numberIn(v['arrow-width'], 1, 4, 'style.arrow-width'),
    fontSize: v['font-size'] === undefined ? base.fontSize : numberIn(v['font-size'], 8, 24, 'style.font-size'),
    font: v.font === undefined ? null : fontFamily(v.font),
    fontWeight: v['font-weight'] === undefined ? base.fontWeight : fontWeight(v['font-weight']),
    nodeGap: v['node-gap'] === undefined ? base.nodeGap : numberIn(v['node-gap'], 12, 120, 'style.node-gap'),
    rankGap: v['rank-gap'] === undefined ? base.rankGap : numberIn(v['rank-gap'], 24, 200, 'style.rank-gap'),
    fill: v.fill === undefined ? base.fill : oneOf(v.fill, FILLS, 'style.fill'),
  };
}

/**
 * One arrow written as text: `A -> B`, `A <-> B: label`, `A - B`, `A ..> B: label`. The operator has a space on each side, so a
 * name may hold a hyphen; the first one found splits the line, and a label is everything after the first colon that follows it.
 */
const ARROW = /^(.*?)\s+(<->|->|\.\.>|-)\s+(.*?)(?:\s*:\s*(.*))?$/;

export function parseGraph(source: string, flavour: Flavour): Graph {
  if (source.length > LIMITS.bytes) throw new TimelineError(`The diagram is larger than ${LIMITS.bytes / 1024} KB.`);
  const doc = parseDocument(source, { version: '1.2', schema: 'core', uniqueKeys: true });
  if (doc.errors.length) {
    const e = doc.errors[0]!;
    throw new TimelineError(e.message.split('\n')[0]!, e.linePos?.[0]?.line);
  }
  let raw: unknown;
  try { raw = doc.toJS({ maxAliasCount: 0 }); } catch { throw new TimelineError('YAML aliases (&, *) are not allowed in a diagram.'); }
  try {
    return build(raw, flavour);
  } catch (e) {
    if (e instanceof TimelineError && e.path && e.line === undefined) locate(doc, source, e);
    throw e;
  }
}

function build(raw: unknown, flavour: Flavour): Graph {
  const what = flavour === 'block' ? 'block diagram' : 'state machine';
  const nodesKey = flavour === 'block' ? 'blocks' : 'states', edgesKey = flavour === 'block' ? 'links' : 'transitions';
  if (!isObj(raw)) throw fail(`A ${what} is a set of settings: title, ${nodesKey}, ${edgesKey}, and so on.`, 'the diagram');
  only(raw, keyNames(flavour, 'top'), 'the diagram');
  const style = parseStyle(raw.style);
  if (isObj(raw.style)) only(raw.style, keyNames(flavour, 'style'), 'style');
  const colors = parseColors(isObj(raw.style) ? raw.style.colors : undefined);

  const list = raw[nodesKey];
  if (!Array.isArray(list) || list.length === 0) throw fail(`A ${what} needs "${nodesKey}": a list with at least one.`, nodesKey);
  if (list.length > LIMITS.nodes) throw fail(`A ${what} can have at most ${LIMITS.nodes} ${nodesKey}.`, nodesKey);

  const typeNames: string[] = [];
  list.forEach((n, i) => { if (isObj(n) && n.type !== undefined) { const t = text(n.type, `${nodesKey}[${i}].type`, 60); if (!typeNames.includes(t)) typeNames.push(t); } });
  const types = resolveTypes(typeNames, colors);

  // The boxes. A plain name is a box with nothing else to say.
  interface Pending { node: Node; contains: unknown[] | null; at: string }
  const pending: Pending[] = list.map((n, i) => {
    const at = `${nodesKey}[${i}]`;
    if (typeof n === 'string' || typeof n === 'number') {
      const name = text(n, at, LIMITS.label);
      return { node: { id: '', name, shape: 'box', type: null, paint: null, notes: [], parent: null, container: false }, contains: null, at };
    }
    if (!isObj(n)) throw fail(`${at} must be a name, or a set of settings (name, id, type, ...).`, at);
    only(n, keyNames(flavour, 'node'), at);
    if (n.name === undefined) throw fail(`${at} needs a "name".`, at);
    const type = n.type === undefined ? null : String(n.type).trim();
    let paint: Paint | null = null;
    if (n.color !== undefined) paint = paintOf(n.color, `${at}.color`);
    else if (type !== null) paint = types.find(t => t.name === type)!.paint;
    const notes = attrLines(n.note, `${at}.note`);
    if (notes.length > LIMITS.notes) throw fail(`${at}.note can have at most ${LIMITS.notes} lines.`, `${at}.note`);
    let contains: unknown[] | null = null;
    if (n.contains !== undefined) {
      if (!Array.isArray(n.contains) || n.contains.length === 0) throw fail(`${at}.contains must be a list of the boxes inside this one.`, `${at}.contains`);
      contains = n.contains;
    }
    return { node: { id: n.id === undefined ? '' : token(n.id, `${at}.id`), name: text(n.name, `${at}.name`, LIMITS.label), shape: 'box', type, paint, notes, parent: null, container: contains !== null }, contains, at };
  });

  // Every box gets an id: the one given, else its name made into a token (and numbered if two names give the same).
  const used = new Set<string>();
  for (const p of pending) if (p.node.id) { if (used.has(p.node.id)) throw fail(`${p.at}.id: the id "${p.node.id}" is used twice.`, `${p.at}.id`); used.add(p.node.id); }
  for (const p of pending) {
    if (p.node.id) continue;
    const base = slug(p.node.name) || 'box';
    let id = base, k = 2;
    while (used.has(id)) id = `${base}-${k++}`;
    used.add(id); p.node.id = id;
  }

  // Which box a name or id means: an id wins; a name must be unique.
  const byId = new Map(pending.map(p => [p.node.id, p]));
  const find = (ref: unknown, where: string): Pending => {
    const key = typeof ref === 'string' || typeof ref === 'number' ? String(ref).trim() : '';
    if (!key) throw fail(`${where} must name a ${flavour === 'block' ? 'block' : 'state'}.`, where);
    const direct = byId.get(key);
    if (direct) return direct;
    const named = pending.filter(p => p.node.name === key);
    if (named.length === 1) return named[0]!;
    if (named.length > 1) throw fail(`${where}: more than one box is called "${key}". Give each an id and use that.`, where);
    throw fail(`${where}: there is no ${flavour === 'block' ? 'block' : 'state'} "${key}". Use a name or id: ${pending.map(p => p.node.id).slice(0, 12).join(', ')}.`, where);
  };

  // Frames: a box that contains others.
  for (const p of pending) {
    if (!p.contains) continue;
    p.contains.forEach((ref, k) => {
      const child = find(ref, `${p.at}.contains[${k}]`);
      if (child === p) throw fail(`${p.at}.contains[${k}]: a box cannot contain itself.`, `${p.at}.contains[${k}]`);
      if (child.node.parent !== null) throw fail(`${p.at}.contains[${k}]: ${child.node.name} is already inside another box.`, `${p.at}.contains[${k}]`);
      child.node.parent = p.node.id;
    });
  }
  for (const p of pending) {                                   // a frame cannot end up inside itself
    const seen = new Set<string>();
    for (let cur: Pending | undefined = p; cur; cur = cur.node.parent ? byId.get(cur.node.parent) : undefined) {
      if (seen.has(cur.node.id)) throw fail(`${p.at}: ${p.node.name} ends up inside itself.`, `${p.at}.contains`);
      seen.add(cur.node.id);
    }
  }

  // The arrows.
  const rawEdges = raw[edgesKey] ?? [];
  if (!Array.isArray(rawEdges)) throw fail(`${edgesKey} must be a list.`, edgesKey);
  if (rawEdges.length > LIMITS.edges) throw fail(`A ${what} can have at most ${LIMITS.edges} ${edgesKey}.`, edgesKey);
  const nodes: Node[] = pending.map(p => p.node);
  const edges: Edge[] = [];
  let extra = 0;
  rawEdges.forEach((item, i) => {
    let e: unknown = item;
    const at = `${edgesKey}[${i}]`;
    let from: unknown, to: unknown, label = '', kind: Edge['kind'] = '->', paint: Paint | null = null, within: string | null = null;
    // `- A -> B: label` written without quotes is read by YAML as a map with one key ("A -> B") and the label as its value: the same thing.
    if (isObj(e) && Object.keys(e).length === 1 && ARROW.test(Object.keys(e)[0]!.trim())) {
      const [[key, value]] = Object.entries(e) as [[string, unknown]];
      e = `${key}: ${value === null || value === undefined ? '' : String(value)}`;
    }
    if (typeof e === 'string') {
      const m = ARROW.exec(e.trim());
      if (!m) throw fail(`${at} is not an arrow. Write it like: ${flavour === 'block' ? 'cpu -> bus: AXI' : 'Idle -> Run: start'} (a space each side of the arrow; ->, <->, - or ..>).`, at);
      from = m[1]; to = m[3]; kind = m[2] as Edge['kind']; label = (m[4] ?? '').trim();
    } else if (isObj(e)) {
      only(e, keyNames(flavour, 'edge'), at);
      if (e.from === undefined || e.to === undefined) throw fail(`${at} needs "from" and "to".`, at);
      from = e.from; to = e.to;
      if (e.label !== undefined) label = text(e.label, `${at}.label`, LIMITS.label);
      if (e.kind !== undefined) kind = oneOf(e.kind, EDGE_KINDS, `${at}.kind`);
      if (e.color !== undefined) paint = paintOf(e.color, `${at}.color`);
      if (e.in !== undefined) within = find(e.in, `${at}.in`).node.id;
    } else throw fail(`${at} must be some text like "A -> B", or a set of settings (from, to, label).`, at);
    if (label.length > LIMITS.label) throw fail(`${at}: the label is longer than ${LIMITS.label} characters.`, at);

    // [*] is the start of a state machine as a source, and its end as a target; each use is a mark of its own.
    const endpoint = (ref: unknown, role: 'from' | 'to'): string => {
      if (flavour === 'state' && isStart(ref)) {
        const id = `${role === 'from' ? 'start' : 'end'}-${++extra}`;
        nodes.push({ id, name: '', shape: role === 'from' ? 'initial' : 'final', type: null, paint: null, notes: [], parent: within, container: false });
        return id;
      }
      const p = find(ref, `${at}.${role}`);
      if (p.node.container) throw fail(`${at}.${role}: ${p.node.name} has boxes inside it. Connect to one of those.`, `${at}.${role}`);
      return p.node.id;
    };
    edges.push({ from: endpoint(from, 'from'), to: endpoint(to, 'to'), label, kind, paint });
  });
  if (nodes.length > LIMITS.nodes + 40) throw fail(`A ${what} can have at most ${LIMITS.nodes} ${nodesKey}.`, nodesKey);

  const warnings: string[] = [];
  const linked = new Set(edges.flatMap(e => [e.from, e.to]));
  const lonely = nodes.filter(n => n.shape === 'box' && !n.container && !linked.has(n.id) && nodes.length > 1);
  if (lonely.length) warnings.push(`${lonely.map(n => n.name).join(', ')} ${lonely.length === 1 ? 'has' : 'have'} no ${edgesKey} to or from ${lonely.length === 1 ? 'it' : 'them'}.`);

  return {
    flavour,
    title: raw.title === undefined ? '' : text(raw.title, 'title', 160),
    id: raw.id === undefined ? '' : token(raw.id, 'id'),
    direction: raw.direction === undefined ? (flavour === 'block' ? 'right' : 'down') : oneOf(raw.direction, DIRECTIONS, 'direction'),
    nodes, edges, style, types, warnings,
  };
}

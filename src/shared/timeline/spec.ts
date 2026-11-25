import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import type { Document } from 'yaml';
import { UNITS, parseDate, parseDuration, parseMargin, shift, todayDay } from './dates.ts';
import type { LabelFormat, Unit } from './dates.ts';
import { FORMATS, GRIDLINES, PALETTE_NAMES, PALETTE_SIZE, TIMELINE_PALETTE, SYMBOLS, WEEK_STARTS, keyNames } from './vocab.ts';
import type { MilestoneSymbol } from './vocab.ts';
import { paintOf, parseColor, shades } from './colors.ts';
export { PALETTE_SIZE, SYMBOLS } from './vocab.ts';
export type { MilestoneSymbol } from './vocab.ts';

/**
 * The author's mistake, in words they can act on. `line` is a line inside the block (counting from 1), and `range` the
 * characters of the text it is about. Both are set when the place is known: from the YAML parser for a syntax error, and
 * for the rest by finding the field named by `path` in the document.
 */
export class TimelineError extends Error {
  line?: number;
  /** The fields it is about, such as `['rows', 0, 'phases', 1, 'end']`. */
  path?: Array<string | number>;
  /** Mark the key itself rather than its value (an unknown key). */
  atKey?: boolean;
  /** Offsets into the source of the block. */
  range?: [number, number];
  constructor(message: string, line?: number, path?: Array<string | number>) { super(message); this.name = 'TimelineError'; this.line = line; this.path = path; }
}

const PATH_TEXT = /^[A-Za-z][\w-]*(?:\[\d+\])?(?:\.[A-Za-z][\w-]*(?:\[\d+\])?)*$/;
/** `rows[0].phases[1]` becomes `['rows', 0, 'phases', 1]`. Descriptive text such as `the timeline` has no path. */
function pathOf(where: string): Array<string | number> {
  if (where.startsWith('range')) return ['range'];
  if (!PATH_TEXT.test(where)) return [];
  return [...where.matchAll(/([A-Za-z][\w-]*)|\[(\d+)\]/g)].map(m => (m[2] !== undefined ? Number(m[2]) : m[1]!));
}
/** A mistake about the field described by `where`. */
export const fail = (message: string, where: string) => new TimelineError(message, undefined, pathOf(where));


export const LIMITS = { bytes: 64 * 1024, rows: 40, phases: 24, milestones: 40, years: 60, ticks: 400 };

/** One stage of a bar. `lo` and `hi` bound where its end may fall; they equal `end` when there is no margin. */
export interface Phase {
  name: string;
  /** A short token to refer to the phase by (`after`), or null. */
  id: string | null;
  start: number; end: number; lo: number; hi: number;
  /** The kind of task, from the phase or its row; null when neither says. */
  type: string | null;
  /** The bar's colour as `#rrggbb`, and the text colour that reads on it. */
  fill: string; on: string;
}
export interface Milestone { name: string; date: number; lo: number; hi: number; symbol: MilestoneSymbol; color: number | null }
export interface Row { label: string; phases: Phase[]; milestones: Milestone[] }

export interface AxisSpec {
  /** Finest tier and the spacing of grid lines. `null` means choose from the range. */
  unit: Unit | null;
  /** Tiers to label, any order. `null` means the unit and the period above it. */
  labels: Unit[] | null;
  format: LabelFormat;
  gridlines: 'none' | 'tick' | 'full';
  weekStart: 0 | 1;
}

export interface Timeline {
  title: string;
  id: string;
  range: { start: number; end: number } | null;
  /** Where the axis begins when only that is set; the end then fits the content. Never set together with `range`. */
  start: number | null;
  today: number | null;
  axis: AxisSpec;
  rows: Row[];
  /** The kinds of task in use, in order of first appearance, with the colour or two colours each is drawn from. */
  types: Array<{ name: string; colors: string[] }>;
}

type Obj = Record<string, unknown>;

export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

export function only(o: Obj, allowed: string[], where: string) {
  for (const k of Object.keys(o)) {
    if (!allowed.includes(k)) {
      const e = fail(`Unknown key "${k}" in ${where}. Allowed: ${allowed.join(', ')}.`, where);
      e.path = [...(e.path ?? []), k];
      e.atKey = true;
      throw e;
    }
  }
}

// Characters XML (and so an SVG file) cannot hold; YAML escapes like "\u0001" can produce them.
export const XML_FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

export function text(v: unknown, where: string, max = 120): string {
  const raw = typeof v === 'number' ? String(v) : v;
  const s = typeof raw === 'string' ? raw.replace(XML_FORBIDDEN, '') : raw;
  if (typeof s !== 'string' || !s.trim()) throw fail(`${where} must be some text.`, where);
  if (s.length > max) throw fail(`${where} is longer than ${max} characters.`, where);
  return s.trim();
}

function date(v: unknown, edge: 'start' | 'end', where: string): number {
  const d = parseDate(typeof v === 'number' ? String(v) : typeof v === 'string' ? v : '', edge);
  if (d === null) throw fail(`${where}: "${String(v)}" is not a date. Use 2026-03-14, 2026-03, 2026-Q2 or 2026.`, where);
  return d;
}

export function oneOf<T extends string>(v: unknown, options: readonly T[], where: string): T {
  if (typeof v === 'string' && (options as readonly string[]).includes(v)) return v as T;
  throw fail(`${where} must be one of: ${options.join(', ')}.`, where);
}

/** `month`, `months`, `Month` all mean the same. */
function unit(v: unknown, where: string): Unit {
  const s = typeof v === 'string' ? v.trim().toLowerCase().replace(/s$/, '') : '';
  return oneOf(s, UNITS, where);
}

function margin(v: unknown, where: string) {
  const m = typeof v === 'string' ? parseMargin(v) : null;
  if (!m) throw fail(`${where}: "${String(v)}" is not a margin. Use 2w, ±3d, or -1w/+3w (units d, w, m, y).`, where);
  return m;
}

function colorIndex(v: unknown, where: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v >= PALETTE_SIZE) throw fail(`${where} must be a whole number from 0 to ${PALETTE_SIZE - 1}.`, where);
  return v;
}

/** The `types` setting: for each kind of task one colour, or two to ramp between. */
function parseTypes(raw: unknown): Map<string, string[]> {
  const out = new Map<string, string[]>();
  if (raw === undefined || raw === null) return out;
  if (!isObj(raw)) throw fail('types must be a set of "type: colour" lines, like  hardware: teal.', 'types');
  for (const [name, v] of Object.entries(raw)) {
    const list = Array.isArray(v) ? v : [v];
    const where = `types.${name}`;
    if (list.length < 1 || list.length > 2) throw fail(`${where} takes one colour, or two to ramp between.`, where);
    out.set(name, list.map(c => {
      const hex = parseColor(c);
      if (!hex) throw fail(`${where}: "${String(c)}" is not a colour. Use a name (${PALETTE_NAMES.join(', ')}), a number 0 to ${PALETTE_SIZE - 1}, or hex like #0a8.`, where);
      return hex;
    }));
  }
  return out;
}

/**
 * Colours the phases that were not given one. A phase with a type takes a shade of its type's colour (the colours from
 * `types`, else the next palette colour for each new type); the phases of a type that have different names get different
 * shades, and a name keeps its shade in every row. A phase with no type takes a palette colour by name, as before.
 */
function paintPhases(rows: Row[], types: Map<string, string[]>): Timeline['types'] {
  const typeOrder: string[] = [];
  const namesOf = new Map<string, string[]>();
  const plain: string[] = [];
  for (const r of rows) for (const p of r.phases) {
    if (p.type === null) { if (!p.fill && !plain.includes(p.name)) plain.push(p.name); continue; }
    if (!typeOrder.includes(p.type)) typeOrder.push(p.type);
    const names = namesOf.get(p.type) ?? [];
    if (!names.includes(p.name)) names.push(p.name);
    namesOf.set(p.type, names);
  }
  const ramp = new Map<string, ReturnType<typeof shades>>();
  typeOrder.forEach((type, i) => {
    const base = types.get(type) ?? [TIMELINE_PALETTE[i % PALETTE_SIZE]![0]];
    ramp.set(type, shades(base, namesOf.get(type)!.length));
  });
  for (const r of rows) for (const p of r.phases) {
    if (p.fill) continue;
    const paint = p.type === null
      ? paintOf(TIMELINE_PALETTE[(plain.indexOf(p.name) + typeOrder.length) % PALETTE_SIZE]![0])
      : (() => { const list = ramp.get(p.type)!; return list[namesOf.get(p.type)!.indexOf(p.name) % list.length]!; })();
    p.fill = paint.fill; p.on = paint.on;
  }
  return typeOrder.map((name, i) => ({ name, colors: types.get(name) ?? [TIMELINE_PALETTE[i % PALETTE_SIZE]![0]] }));
}

/** A name for exporting. It cannot be only digits, because a number on the command line means a position. */
function timelineId(v: unknown): string {
  const id = text(v, 'id', 60);
  if (/^\d+$/.test(id)) throw fail(`id "${id}" is only digits, which would be taken for a position. Add a letter, such as "t${id}".`, 'id');
  return id;
}

function parseAxis(raw: unknown): AxisSpec {
  const axis: AxisSpec = { unit: null, labels: null, format: 'short', gridlines: 'full', weekStart: 1 };
  if (raw === undefined || raw === null) return axis;
  if (!isObj(raw)) throw fail('axis must be a set of settings.', 'axis');
  only(raw, keyNames('axis'), 'axis');
  if (raw.unit !== undefined && raw.unit !== 'auto') axis.unit = unit(raw.unit, 'axis.unit');
  if (raw.labels !== undefined) {
    const list = Array.isArray(raw.labels) ? raw.labels : [raw.labels];
    const units = [...new Set(list.map((u, i) => unit(u, `axis.labels[${i}]`)))];
    if (units.length === 0 || units.length > 3) throw fail('axis.labels takes from one to three units.', 'axis.labels');
    axis.labels = units.sort((a, b) => UNITS.indexOf(a) - UNITS.indexOf(b));
  }
  if (raw.format !== undefined) axis.format = oneOf(raw.format, FORMATS, 'axis.format');
  if (raw.gridlines !== undefined) axis.gridlines = oneOf(raw.gridlines, GRIDLINES, 'axis.gridlines');
  if (raw['week-start'] !== undefined) axis.weekStart = oneOf(raw['week-start'], WEEK_STARTS, 'axis.week-start') === 'monday' ? 1 : 0;
  return axis;
}

function parseRow(raw: unknown, i: number): Row {
  const at = `rows[${i}]`;
  if (!isObj(raw)) throw fail(`${at} must be a set of settings (label, phases, milestones).`, at);
  only(raw, keyNames('row'), at);
  const label = raw.label === undefined ? '' : text(raw.label, `${at}.label`);
  const rowType = raw.type === undefined ? null : text(raw.type, `${at}.type`, 60);
  let cursor: number | null = raw.start === undefined ? null : date(raw.start, 'start', `${at}.start`);

  const phases: Phase[] = [];
  const rawPhases = raw.phases ?? [];
  if (!Array.isArray(rawPhases)) throw fail(`${at}.phases must be a list.`, `${at}.phases`);
  if (rawPhases.length > LIMITS.phases) throw fail(`${at} has more than ${LIMITS.phases} phases.`, `${at}.phases`);
  rawPhases.forEach((p, j) => {
    const pa = `${at}.phases[${j}]`;
    if (!isObj(p)) throw fail(`${pa} must be a set of settings (name, end, ...).`, pa);
    only(p, keyNames('phase'), pa);
    const name = text(p.name, `${pa}.name`, 60);
    const start = p.start !== undefined ? date(p.start, 'start', `${pa}.start`) : cursor;
    if (start === null) throw fail(`${pa} needs a start: set "start" on this phase or on the row.`, pa);
    if ((p.end === undefined) === (p.duration === undefined)) throw fail(`${pa} needs exactly one of "end" or "duration".`, pa);
    let end: number;
    if (p.end !== undefined) end = date(p.end, 'end', `${pa}.end`);
    else {
      const dur = typeof p.duration === 'string' ? parseDuration(p.duration) : null;
      if (!dur) throw fail(`${pa}.duration: "${String(p.duration)}" is not a length. Use 10d, 6w, 3m or 2y.`, `${pa}.duration`);
      end = shift(start, dur, 1);
    }
    if (end < start) throw fail(`${pa} ("${name}") ends before it starts.`, pa);
    let lo = end, hi = end;
    if (p.margin !== undefined) { const m = margin(p.margin, `${pa}.margin`); lo = shift(end, m.early, -1); hi = shift(end, m.late, 1); }
    let id: string | null = null;
    if (p.id !== undefined) {
      id = text(p.id, `${pa}.id`, 30);
      if (!/^[A-Za-z][\w-]*$/.test(id)) throw fail(`${pa}.id "${id}" must be a short token: letters, digits, "-" or "_", starting with a letter.`, `${pa}.id`);
      if (phases.some(q => q.id === id)) throw fail(`${pa}.id "${id}" is already used by another phase in this row.`, `${pa}.id`);
    }
    const type = p.type === undefined ? rowType : text(p.type, `${pa}.type`, 60);
    let fill = '', on = '';
    if (p.color !== undefined) {
      const c = parseColor(p.color);
      if (!c) throw fail(`${pa}.color: "${String(p.color)}" is not a colour. Use a name (${PALETTE_NAMES.join(', ')}), a number 0 to ${PALETTE_SIZE - 1}, or hex like #0a8.`, `${pa}.color`);
      ({ fill, on } = paintOf(c));
    }
    phases.push({ name, id, start, end, lo, hi, type, fill, on });
    cursor = end;
  });

  const milestones: Milestone[] = [];
  const rawMs = raw.milestones ?? [];
  if (!Array.isArray(rawMs)) throw fail(`${at}.milestones must be a list.`, `${at}.milestones`);
  if (rawMs.length > LIMITS.milestones) throw fail(`${at} has more than ${LIMITS.milestones} milestones.`, `${at}.milestones`);
  rawMs.forEach((m, j) => {
    const ma = `${at}.milestones[${j}]`;
    if (!isObj(m)) throw fail(`${ma} must be a set of settings (name, date, ...).`, ma);
    only(m, keyNames('milestone'), ma);
    if ((m.date === undefined) === (m.after === undefined)) throw fail(`${ma} needs exactly one of "date" or "after" (the id or name of a phase in this row, to sit at its end).`, ma);
    let d: number;
    if (m.after !== undefined) {
      const target = typeof m.after === 'string' ? phases.find(p => p.id === m.after) ?? phases.find(p => p.name === m.after) : undefined;
      if (!target) throw fail(`${ma}.after: ${phases.length ? `"${String(m.after)}" is not a phase of this row. Use an id or name: ${phases.map(p => p.id ?? p.name).join(', ')}.` : 'this row has no phases to follow.'}`, `${ma}.after`);
      d = target.end;
    } else d = date(m.date, 'start', `${ma}.date`);
    let lo = d, hi = d;
    if (m.margin !== undefined) { const mm = margin(m.margin, `${ma}.margin`); lo = shift(d, mm.early, -1); hi = shift(d, mm.late, 1); }
    milestones.push({
      name: text(m.name, `${ma}.name`, 60), date: d, lo, hi,
      symbol: m.symbol === undefined ? 'diamond' : oneOf(m.symbol, SYMBOLS, `${ma}.symbol`),
      color: m.color === undefined ? null : colorIndex(m.color, `${ma}.color`),
    });
  });
  return { label, phases, milestones };
}

/** Reads the YAML inside a ```timeline block. Throws TimelineError for anything an author can fix. */
export function parseTimeline(source: string, now = todayDay()): Timeline {
  if (source.length > LIMITS.bytes) throw new TimelineError(`The timeline is larger than ${LIMITS.bytes / 1024} KB.`);
  const doc = parseDocument(source, { version: '1.2', schema: 'core', uniqueKeys: true });
  if (doc.errors.length) {
    const e = doc.errors[0]!;
    throw new TimelineError(e.message.split('\n')[0]!, e.linePos?.[0]?.line);
  }
  let raw: unknown;
  try { raw = doc.toJS({ maxAliasCount: 0 }); } catch { throw new TimelineError('YAML aliases (&, *) are not allowed in a timeline.'); }
  try {
    return build(raw, now);
  } catch (e) {
    if (e instanceof TimelineError && e.path && e.line === undefined) locate(doc, source, e);
    throw e;
  }
}

/** Finds the field a mistake is about, so the editor can mark exactly it. If it is not there (a missing key), the nearest one that is. */
export function locate(doc: Document, source: string, e: TimelineError) {
  let node: unknown = doc.contents;
  let at: { node: unknown; key: unknown } = { node, key: null };
  for (const seg of e.path!) {
    if (isMap(node)) {
      const pair = node.items.find(p => isScalar(p.key) && String(p.key.value) === String(seg));
      if (!pair) break;
      node = pair.value;
      at = { node, key: pair.key };
    } else if (isSeq(node) && typeof seg === 'number' && node.items[seg] !== undefined) {
      node = node.items[seg];
      at = { node, key: at.key };
    } else break;
  }
  const rangeOf = (n: unknown) => (n && typeof n === 'object' && 'range' in n ? ((n as { range?: [number, number, number] | null }).range ?? null) : null);
  const r = (e.atKey ? rangeOf(at.key) : null) ?? rangeOf(at.node) ?? rangeOf(at.key) ?? [0, source.indexOf('\n') < 0 ? source.length : source.indexOf('\n')];
  e.range = [r[0], r[1]];
  e.line = source.slice(0, r[0]).split('\n').length;
}

/** Turns the settings read from the YAML into a timeline. */
function build(raw: unknown, now: number): Timeline {
  if (!isObj(raw)) throw fail('A timeline is a set of settings: title, rows, axis, and so on.', 'the timeline');
  only(raw, keyNames('top'), 'the timeline');

  const rawRows = raw.rows;
  if (!Array.isArray(rawRows) || rawRows.length === 0) throw fail('A timeline needs "rows": a list with at least one row.', 'rows');
  if (rawRows.length > LIMITS.rows) throw fail(`A timeline can have at most ${LIMITS.rows} rows.`, 'rows');
  const types = parseTypes(raw.types);
  const rows = rawRows.map((r, i) => parseRow(r, i));
  const usedTypes = paintPhases(rows, types);

  let range: Timeline['range'] = null;
  if (raw.range !== undefined) {
    let a: unknown, b: unknown;
    if (typeof raw.range === 'string') [a, b] = raw.range.split('..').map(s => s.trim());
    else if (isObj(raw.range)) { only(raw.range, keyNames('range'), 'range'); a = raw.range.start; b = raw.range.end; }
    if (a === undefined || b === undefined || b === '') throw fail('range takes two dates, like "2026-01 .. 2027-06".', 'range');
    range = { start: date(a, 'start', 'range start'), end: date(b, 'end', 'range end') };
    if (range.end <= range.start) throw fail('range ends before it starts.', 'range');
    if ((range.end - range.start) / 365.25 > LIMITS.years) throw fail(`range is longer than ${LIMITS.years} years.`, 'range');
  }

  let start: number | null = null;
  if (raw.start !== undefined) {
    if (range) throw fail('Set either start or range, not both: range already says where the axis begins.', 'start');
    start = date(raw.start, 'start', 'start');
    if (rows.every(r => r.phases.every(p => p.end <= start! || p.end === p.start) && r.milestones.every(m => m.hi < start!))) throw fail('Nothing in the timeline falls after start, so there would be nothing to draw.', 'start');
  }

  let today: number | null = null;
  if (raw.today === true) today = now;
  else if (raw.today !== undefined && raw.today !== false) today = date(raw.today, 'start', 'today');

  return {
    title: raw.title === undefined ? '' : text(raw.title, 'title', 160),
    id: raw.id === undefined ? '' : timelineId(raw.id),
    range, start, today, axis: parseAxis(raw.axis), rows, types: usedTypes,
  };
}

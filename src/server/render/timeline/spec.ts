import { parseDocument } from 'yaml';
import { UNITS, parseDate, parseDuration, parseMargin, shift, todayDay } from './dates.ts';
import type { LabelFormat, Unit } from './dates.ts';

/** The author's mistake, in words they can act on. `line` is a line inside the block, when the YAML parser knows it. */
export class TimelineError extends Error {
  line?: number;
  constructor(message: string, line?: number) { super(message); this.name = 'TimelineError'; this.line = line; }
}

export const SYMBOLS = ['diamond', 'circle', 'triangle', 'flag', 'star'] as const;
export type MilestoneSymbol = (typeof SYMBOLS)[number];
export const PALETTE_SIZE = 8;

export const LIMITS = { bytes: 64 * 1024, rows: 40, phases: 24, milestones: 40, years: 60, ticks: 400 };

/** One stage of a bar. `lo` and `hi` bound where its end may fall; they equal `end` when there is no margin. */
export interface Phase { name: string; start: number; end: number; lo: number; hi: number; color: number }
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
  today: number | null;
  axis: AxisSpec;
  rows: Row[];
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function only(o: Obj, allowed: string[], where: string) {
  for (const k of Object.keys(o)) {
    if (!allowed.includes(k)) throw new TimelineError(`Unknown key "${k}" in ${where}. Allowed: ${allowed.join(', ')}.`);
  }
}

// Characters XML (and so an SVG file) cannot hold; YAML escapes like "\u0001" can produce them.
const XML_FORBIDDEN = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

function text(v: unknown, where: string, max = 120): string {
  const raw = typeof v === 'number' ? String(v) : v;
  const s = typeof raw === 'string' ? raw.replace(XML_FORBIDDEN, '') : raw;
  if (typeof s !== 'string' || !s.trim()) throw new TimelineError(`${where} must be some text.`);
  if (s.length > max) throw new TimelineError(`${where} is longer than ${max} characters.`);
  return s.trim();
}

function date(v: unknown, edge: 'start' | 'end', where: string): number {
  const d = parseDate(typeof v === 'number' ? String(v) : typeof v === 'string' ? v : '', edge);
  if (d === null) throw new TimelineError(`${where}: "${String(v)}" is not a date. Use 2026-03-14, 2026-03, 2026-Q2 or 2026.`);
  return d;
}

function oneOf<T extends string>(v: unknown, options: readonly T[], where: string): T {
  if (typeof v === 'string' && (options as readonly string[]).includes(v)) return v as T;
  throw new TimelineError(`${where} must be one of: ${options.join(', ')}.`);
}

/** `month`, `months`, `Month` all mean the same. */
function unit(v: unknown, where: string): Unit {
  const s = typeof v === 'string' ? v.trim().toLowerCase().replace(/s$/, '') : '';
  return oneOf(s, UNITS, where);
}

function margin(v: unknown, where: string) {
  const m = typeof v === 'string' ? parseMargin(v) : null;
  if (!m) throw new TimelineError(`${where}: "${String(v)}" is not a margin. Use 2w, ±3d, or -1w/+3w (units d, w, m, y).`);
  return m;
}

function colorIndex(v: unknown, where: string): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v >= PALETTE_SIZE) throw new TimelineError(`${where} must be a whole number from 0 to ${PALETTE_SIZE - 1}.`);
  return v;
}

/** A name for exporting. It cannot be only digits, because a number on the command line means a position. */
function timelineId(v: unknown): string {
  const id = text(v, 'id', 60);
  if (/^\d+$/.test(id)) throw new TimelineError(`id "${id}" is only digits, which would be taken for a position. Add a letter, such as "t${id}".`);
  return id;
}

function parseAxis(raw: unknown): AxisSpec {
  const axis: AxisSpec = { unit: null, labels: null, format: 'short', gridlines: 'full', weekStart: 1 };
  if (raw === undefined || raw === null) return axis;
  if (!isObj(raw)) throw new TimelineError('axis must be a set of settings.');
  only(raw, ['unit', 'labels', 'format', 'gridlines', 'week-start'], 'axis');
  if (raw.unit !== undefined && raw.unit !== 'auto') axis.unit = unit(raw.unit, 'axis.unit');
  if (raw.labels !== undefined) {
    const list = Array.isArray(raw.labels) ? raw.labels : [raw.labels];
    const units = [...new Set(list.map((u, i) => unit(u, `axis.labels[${i}]`)))];
    if (units.length === 0 || units.length > 3) throw new TimelineError('axis.labels takes from one to three units.');
    axis.labels = units.sort((a, b) => UNITS.indexOf(a) - UNITS.indexOf(b));
  }
  if (raw.format !== undefined) axis.format = oneOf(raw.format, ['short', 'long', 'numeric'] as const, 'axis.format');
  if (raw.gridlines !== undefined) axis.gridlines = oneOf(raw.gridlines, ['none', 'tick', 'full'] as const, 'axis.gridlines');
  if (raw['week-start'] !== undefined) axis.weekStart = oneOf(raw['week-start'], ['monday', 'sunday'] as const, 'axis.week-start') === 'monday' ? 1 : 0;
  return axis;
}

function parseRow(raw: unknown, i: number, colors: Map<string, number>): Row {
  const at = `rows[${i}]`;
  if (!isObj(raw)) throw new TimelineError(`${at} must be a set of settings (label, phases, milestones).`);
  only(raw, ['label', 'start', 'phases', 'milestones'], at);
  const label = raw.label === undefined ? '' : text(raw.label, `${at}.label`);
  let cursor: number | null = raw.start === undefined ? null : date(raw.start, 'start', `${at}.start`);

  const phases: Phase[] = [];
  const rawPhases = raw.phases ?? [];
  if (!Array.isArray(rawPhases)) throw new TimelineError(`${at}.phases must be a list.`);
  if (rawPhases.length > LIMITS.phases) throw new TimelineError(`${at} has more than ${LIMITS.phases} phases.`);
  rawPhases.forEach((p, j) => {
    const pa = `${at}.phases[${j}]`;
    if (!isObj(p)) throw new TimelineError(`${pa} must be a set of settings (name, end, ...).`);
    only(p, ['name', 'start', 'end', 'duration', 'margin', 'color'], pa);
    const name = text(p.name, `${pa}.name`, 60);
    const start = p.start !== undefined ? date(p.start, 'start', `${pa}.start`) : cursor;
    if (start === null) throw new TimelineError(`${pa} needs a start: set "start" on this phase or on the row.`);
    if ((p.end === undefined) === (p.duration === undefined)) throw new TimelineError(`${pa} needs exactly one of "end" or "duration".`);
    let end: number;
    if (p.end !== undefined) end = date(p.end, 'end', `${pa}.end`);
    else {
      const dur = typeof p.duration === 'string' ? parseDuration(p.duration) : null;
      if (!dur || dur.n === 0) throw new TimelineError(`${pa}.duration: "${String(p.duration)}" is not a length. Use 10d, 6w, 3m or 2y.`);
      end = shift(start, dur, 1);
    }
    if (end <= start) throw new TimelineError(`${pa} ("${name}") ends before it starts.`);
    let lo = end, hi = end;
    if (p.margin !== undefined) { const m = margin(p.margin, `${pa}.margin`); lo = shift(end, m.early, -1); hi = shift(end, m.late, 1); }
    let color: number;
    if (p.color !== undefined) color = colorIndex(p.color, `${pa}.color`);
    else {
      if (!colors.has(name)) colors.set(name, colors.size % PALETTE_SIZE);
      color = colors.get(name)!;
    }
    phases.push({ name, start, end, lo, hi, color });
    cursor = end;
  });

  const milestones: Milestone[] = [];
  const rawMs = raw.milestones ?? [];
  if (!Array.isArray(rawMs)) throw new TimelineError(`${at}.milestones must be a list.`);
  if (rawMs.length > LIMITS.milestones) throw new TimelineError(`${at} has more than ${LIMITS.milestones} milestones.`);
  rawMs.forEach((m, j) => {
    const ma = `${at}.milestones[${j}]`;
    if (!isObj(m)) throw new TimelineError(`${ma} must be a set of settings (name, date, ...).`);
    only(m, ['name', 'date', 'margin', 'symbol', 'color'], ma);
    const d = date(m.date, 'start', `${ma}.date`);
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
  if (!isObj(raw)) throw new TimelineError('A timeline is a set of settings: title, rows, axis, and so on.');
  only(raw, ['title', 'id', 'range', 'today', 'axis', 'rows'], 'the timeline');

  const rawRows = raw.rows;
  if (!Array.isArray(rawRows) || rawRows.length === 0) throw new TimelineError('A timeline needs "rows": a list with at least one row.');
  if (rawRows.length > LIMITS.rows) throw new TimelineError(`A timeline can have at most ${LIMITS.rows} rows.`);
  const colors = new Map<string, number>();
  const rows = rawRows.map((r, i) => parseRow(r, i, colors));

  let range: Timeline['range'] = null;
  if (raw.range !== undefined) {
    let a: unknown, b: unknown;
    if (typeof raw.range === 'string') [a, b] = raw.range.split('..').map(s => s.trim());
    else if (isObj(raw.range)) { only(raw.range, ['start', 'end'], 'range'); a = raw.range.start; b = raw.range.end; }
    if (a === undefined || b === undefined || b === '') throw new TimelineError('range takes two dates, like "2026-01 .. 2027-06".');
    range = { start: date(a, 'start', 'range start'), end: date(b, 'end', 'range end') };
    if (range.end <= range.start) throw new TimelineError('range ends before it starts.');
    if ((range.end - range.start) / 365.25 > LIMITS.years) throw new TimelineError(`range is longer than ${LIMITS.years} years.`);
  }

  let today: number | null = null;
  if (raw.today === true) today = now;
  else if (raw.today !== undefined && raw.today !== false) today = date(raw.today, 'start', 'today');

  return {
    title: raw.title === undefined ? '' : text(raw.title, 'title', 160),
    id: raw.id === undefined ? '' : timelineId(raw.id),
    range, today, axis: parseAxis(raw.axis), rows,
  };
}

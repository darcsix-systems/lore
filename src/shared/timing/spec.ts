import { parseDocument } from 'yaml';
import { TimelineError, fail, isObj, locate, oneOf, only, text } from '../timeline/spec.ts';
import {
  ARROW_KINDS, BUS_ENDS, BUS_FILLS, CLOCKS, GRIDS, PALETTES, PALETTE_NAMES, PALETTE_SIZE, PLACES, keyNames,
} from './vocab.ts';
import type { ArrowKind, PaletteName } from './vocab.ts';

// A timing diagram's mistakes are reported the same way as a timeline's: the same error, found in the source the same way.
export { TimelineError as TimingError } from '../timeline/spec.ts';
export { PALETTE_NAMES, PALETTE_SIZE } from './vocab.ts';

export const LIMITS = { bytes: 64 * 1024, signals: 60, ticks: 200, arrows: 80, groups: 20, label: 40, regions: 30, marks: 120, legend: 12 };

/** A colour: a place in the palette (which differs by page colour) or fixed hex as `#rrggbb`. */
export type Paint = { palette: number } | { hex: string };

/**
 * What a signal does during one tick.
 * `0`, `1`, `x` (unknown), `z` (high impedance) and `bus` are levels; `p` and `n` are a clock pulse, high then low or low then high.
 */
export type Level = '0' | '1' | 'x' | 'z' | 'bus' | 'p' | 'n';
export interface Tick {
  level: Level;
  /** The text of a bus value. */
  label: string;
  /** A new value (an edge, a new bus value) begins at the start of this tick. False when the one before carries on. */
  fresh: boolean;
  /** A break in time is drawn in this tick. */
  gap: boolean;
}

export interface Signal {
  name: string;
  id: string | null;
  type: string | null;
  /** Null when neither the signal nor its type has a colour: it is drawn in the page's text colour (a clock, in a muted one). */
  paint: Paint | null;
  clock: boolean;
  /** Ticks the wave is shifted later, 0 or more. */
  phase: number;
  /** Exactly `Timing.ticks` of them. */
  ticks: Tick[];
  /** Index into `Timing.groups`, or null. */
  group: number | null;
}

export interface Group { name: string; first: number; last: number }

export interface Point { signal: number; tick: number }
export interface Arrow { from: Point; to: Point; kind: ArrowKind; text: string; place: 'inline' | 'bottom' }
/** A shaded span of time across all signals, with an optional label below. */
export interface Region { from: number; to: number; text: string; paint: Paint }
/** A dot on a signal. */
export interface Mark { at: Point; paint: Paint }
export interface LegendItem { text: string; swatch: { kind: 'mark' | 'region'; paint: Paint } | null }

export interface Style {
  palette: PaletteName;
  lineWidth: number;
  arrowWidth: number;
  gridWidth: number;
  /** The base text size; every other size in the drawing is a multiple of it. */
  fontSize: number;
  /** A font-family list, or null for the page's own font. */
  font: string | null;
  fontWeight: number;
  slope: number;
  rowHeight: number;
  tickWidth: number;
  busFill: (typeof BUS_FILLS)[number];
  busEnds: (typeof BUS_ENDS)[number];
}

export interface Timing {
  title: string;
  id: string;
  header: string;
  footer: string;
  ticks: number;
  numbers: boolean;
  first: number;
  grid: (typeof GRIDS)[number];
  signals: Signal[];
  groups: Group[];
  arrows: Arrow[];
  regions: Region[];
  marks: Mark[];
  legend: LegendItem[];
  style: Style;
  /** The kinds of signal in use, in order of first appearance, and the colour of each. */
  types: Array<{ name: string; paint: Paint }>;
}

type Obj = Record<string, unknown>;

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** A colour as written: a palette name, a number, or hex. */
function paintOf(v: unknown, where: string): Paint {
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

function numberIn(v: unknown, lo: number, hi: number, where: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw fail(`${where} must be a number from ${lo} to ${hi}.`, where);
  return v;
}

function token(v: unknown, where: string, what: string): string {
  const s = text(v, where, 30);
  if (!/^[A-Za-z][\w-]*$/.test(s)) throw fail(`${where} "${s}" must be a short token: letters, digits, "-" or "_", starting with a letter. ${what}`, where);
  return s;
}

/** Splits a wave into its entries: a `[bus label]` may hold spaces, and brackets one level deep (`[D0[3:0]]`); everything else is separated by spaces. */
export function waveTokens(wave: string): string[] {
  return wave.match(/z?\[(?:[^[\]]|\[[^\]]*\])*\]|[^\s[]+|\[/g) ?? [];
}

const SINGLE = new Set(['0', '1', 'x', 'z', '=', 'p', 'n', '.', '|']);

/** Reads one wave. `data` supplies the labels of the `=` entries. Returns the ticks the author wrote, before they are padded. */
function parseWave(wave: string, data: string[] | null, where: string): Tick[] {
  const out: Tick[] = [];
  let used = 0;
  for (const t of waveTokens(wave)) {
    const prev = out.at(-1);
    if (t === '.' || t === '|') {
      if (!prev) throw fail(`${where}: a wave cannot start with "${t}": there is nothing before it to carry on.`, where);
      out.push({ ...prev, fresh: prev.level === 'p' || prev.level === 'n' ? t === '.' : false, gap: t === '|' });
      continue;
    }
    if (t.startsWith('[') || t.startsWith('z[')) {
      if (!t.endsWith(']')) throw fail(`${where}: the bus label ${t} has no closing "]".`, where);
      const z = t.startsWith('z');
      const inner = t.slice(z ? 2 : 1, -1).trim();
      out.push({ level: z ? 'z' : 'bus', label: inner === '' ? '' : text(inner, `${where} bus label`, LIMITS.label), fresh: true, gap: false });
      continue;
    }
    if (!SINGLE.has(t)) {
      const hint = /^[01xzpn=.|]+$/.test(t) ? ' Separate the ticks with spaces: 1 0 1, not 101.' : ' A tick is one of 0 1 x z p n = . | or a [label].';
      throw fail(`${where}: "${t}" is not a wave entry.${hint}`, where);
    }
    if (t === '=') {
      if (data && used >= data.length) throw fail(`${where}: the wave has more "=" entries than the data list has labels (${data.length}).`, where);
      out.push({ level: 'bus', label: data ? data[used++]! : '', fresh: true, gap: false });
    } else out.push({ level: t as Level, label: '', fresh: true, gap: false });
  }
  if (data && used < data.length) throw fail(`${where}: the data list has ${data.length} labels but the wave has only ${used} "=" entries.`, where);
  if (out.length === 0) throw fail(`${where} needs at least one entry.`, where);
  return out;
}

/** Holds the last value to the end of the diagram. */
function pad(ticks: Tick[], count: number): Tick[] {
  const last = ticks.at(-1)!;
  const clocky = last.level === 'p' || last.level === 'n';
  const more: Tick[] = [];
  for (let i = ticks.length; i < count; i++) more.push({ ...last, fresh: clocky, gap: false });
  return [...ticks, ...more];
}

interface RawSignal { raw: Obj; at: string; group: number | null }

function parseStrings(v: unknown, where: string): string[] {
  if (!Array.isArray(v)) throw fail(`${where} must be a list of labels.`, where);
  return v.map((x, i) => text(x, `${where}[${i}]`, LIMITS.label));
}

const REF = '(.+?)@(\\d+(?:\\.\\d+)?)';
const ARROW_TEXT = new RegExp(`^\\s*${REF}\\s*(<->|->|~>|-)\\s*${REF}\\s*(?::\\s*(.*?))?\\s*$`);

interface RawArrow { from: string; to: string; kind: ArrowKind; text: string; place: 'inline' | 'bottom' }

/** An arrow is a line of text like `PSEL@1 -> PENABLE@2: setup`, or a set of settings with from, to, kind and text. */
function rawArrow(v: unknown, at: string): RawArrow {
  if (typeof v === 'string') {
    const m = ARROW_TEXT.exec(v);
    if (!m) throw fail(`${at}: "${v}" is not an arrow. Write it like PSEL@1 -> PENABLE@2: setup. The kinds are ${ARROW_KINDS.join('  ')}.`, at);
    return { from: `${m[1]}@${m[2]}`, to: `${m[4]}@${m[5]}`, kind: m[3] as ArrowKind, text: m[6] ?? '', place: 'inline' };
  }
  if (!isObj(v)) throw fail(`${at} must be a line like "PSEL@1 -> PENABLE@2: setup", or a set of settings (from, to, kind, text).`, at);
  only(v, keyNames('arrow'), at);
  if (typeof v.from !== 'string' || typeof v.to !== 'string') throw fail(`${at} needs "from" and "to", each like PSEL@1.`, at);
  return {
    from: v.from, to: v.to,
    kind: v.kind === undefined ? '->' : oneOf(v.kind, ARROW_KINDS, `${at}.kind`),
    text: v.text === undefined ? '' : text(v.text, `${at}.text`, LIMITS.label),
    place: v.place === undefined ? 'inline' : oneOf(v.place, PLACES, `${at}.place`),
  };
}

function build(raw: unknown): Timing {
  if (!isObj(raw)) throw fail('A timing diagram is a set of settings: title, signals, arrows, and so on.', 'the diagram');
  only(raw, keyNames('top'), 'the diagram');

  const style = parseStyle(raw.style);
  const colors = parseColors(isObj(raw.style) ? raw.style.colors : undefined);

  // The list of signals, with groups taken out into a flat list.
  if (!Array.isArray(raw.signals) || raw.signals.length === 0) throw fail('A timing diagram needs "signals": a list with at least one signal.', 'signals');
  const flat: RawSignal[] = [];
  const groups: Group[] = [];
  raw.signals.forEach((item, i) => {
    const at = `signals[${i}]`;
    if (isObj(item) && item.group !== undefined) {
      only(item, keyNames('group'), at);
      if (groups.length >= LIMITS.groups) throw fail(`A timing diagram can have at most ${LIMITS.groups} groups.`, at);
      if (!Array.isArray(item.signals) || item.signals.length === 0) throw fail(`${at} is a group, so it needs "signals": a list with at least one signal.`, `${at}.signals`);
      const first = flat.length;
      item.signals.forEach((s, j) => flat.push({ raw: s as Obj, at: `${at}.signals[${j}]`, group: groups.length }));
      groups.push({ name: text(item.group, `${at}.group`, 60), first, last: flat.length - 1 });
    } else flat.push({ raw: item as Obj, at, group: null });
  });
  if (flat.length > LIMITS.signals) throw fail(`A timing diagram can have at most ${LIMITS.signals} signals.`, 'signals');

  // First pass: how wide is it?
  const waves = flat.map(({ raw: s, at, group }) => {
    if (!isObj(s)) throw fail(`${at} must be a set of settings (name, wave, ...).`, at);
    only(s, keyNames('signal'), at);
    text(s.name, `${at}.name`, 60);
    if (s.clock !== undefined && (s.wave !== undefined || s.data !== undefined)) throw fail(`${at} is a clock, so it cannot also have a wave or data.`, `${at}.clock`);
    if (s.clock === undefined && s.wave === undefined) throw fail(`${at} needs a "wave" (one entry per tick) or a "clock".`, at);
    let ticks: Tick[] | null = null;
    if (s.wave !== undefined) {
      const wave = typeof s.wave === 'number' ? String(s.wave) : s.wave;      // a lone 0 or 1 is read by YAML as a number
      if (typeof wave !== 'string') throw fail(`${at}.wave must be text such as "0 1 [DATA] . x". If it starts with "[", put it in quotes.`, `${at}.wave`);
      ticks = parseWave(wave, s.data === undefined ? null : parseStrings(s.data, `${at}.data`), `${at}.wave`);
    } else if (s.data !== undefined) throw fail(`${at}.data only goes with a wave.`, `${at}.data`);
    return { s, at, group, ticks };
  });
  const longest = Math.max(0, ...waves.map(w => w.ticks?.length ?? 0));
  let count = longest;
  if (raw.ticks !== undefined) {
    if (typeof raw.ticks !== 'number' || !Number.isInteger(raw.ticks) || raw.ticks < 1 || raw.ticks > LIMITS.ticks) throw fail(`ticks must be a whole number from 1 to ${LIMITS.ticks}.`, 'ticks');
    count = raw.ticks;
    if (longest > count) throw fail(`A wave has ${longest} ticks, more than ticks: ${count}.`, 'ticks');
  }
  if (count === 0) throw fail('Every signal is a clock, so say how wide the diagram is with ticks, such as ticks: 8.', 'ticks');
  if (count > LIMITS.ticks) throw fail(`A timing diagram can have at most ${LIMITS.ticks} ticks.`, 'signals');

  // Types and their colours: the ones named in style.colors keep their colour, the rest take the next free place in the palette.
  const typeNames: string[] = [];
  for (const w of waves) if (w.s.type !== undefined) {
    const t = text(w.s.type, `${w.at}.type`, 60);
    if (!typeNames.includes(t)) typeNames.push(t);
  }
  for (const name of colors.keys()) if (!typeNames.includes(name)) throw fail(`style.colors names "${name}", but no signal has that type.`, 'style');
  const taken = new Set([...colors.values()].flatMap(p => ('palette' in p ? [p.palette] : [])));
  let nextFree = 0;
  const types = typeNames.map(name => {
    let paint = colors.get(name);
    if (!paint) { while (taken.has(nextFree % PALETTE_SIZE) && taken.size < PALETTE_SIZE) nextFree++; paint = { palette: nextFree++ % PALETTE_SIZE }; }
    return { name, paint };
  });

  const signals: Signal[] = waves.map(({ s, at, group, ticks }) => {
    const clock = s.clock !== undefined ? oneOf(s.clock, CLOCKS, `${at}.clock`) : null;
    const phase = s.phase === undefined ? 0 : numberIn(s.phase, 0, count, `${at}.phase`);
    const made = clock ? pad([{ level: clock === 'rising' ? 'p' : 'n', label: '', fresh: true, gap: false }], count) : pad(ticks!, count);
    const type = s.type === undefined ? null : String(s.type).trim();
    let paint: Paint | null = null;
    if (s.color !== undefined) paint = paintOf(s.color, `${at}.color`);
    else if (type !== null) paint = types.find(t => t.name === type)!.paint;
    return {
      name: text(s.name, `${at}.name`, 60),
      id: s.id === undefined ? null : token(s.id, `${at}.id`, 'It is for arrows.'),
      type, paint, clock: clock !== null, phase, ticks: made, group,
    };
  });
  const ids = new Set<string>();
  signals.forEach((s, i) => { if (s.id) { if (ids.has(s.id)) throw fail(`signals: the id "${s.id}" is used twice.`, `signals[${i}]`); ids.add(s.id); } });

  // Arrows refer to a signal by id, or by name, and to a point in time.
  const rawArrows = raw.arrows ?? [];
  if (!Array.isArray(rawArrows)) throw fail('arrows must be a list.', 'arrows');
  if (rawArrows.length > LIMITS.arrows) throw fail(`A timing diagram can have at most ${LIMITS.arrows} arrows.`, 'arrows');
  const point = (ref: string, at: string): Point => {
    const m = /^(.+?)@(\d+(?:\.\d+)?)$/.exec(ref.trim());
    if (!m) throw fail(`${at}: "${ref}" is not a point. Write a signal and a tick, like PSEL@1.`, at);
    const key = m[1]!.trim();
    const byId = signals.findIndex(s => s.id === key);
    const named = signals.flatMap((s, i) => (s.name === key ? [i] : []));
    if (byId < 0 && named.length === 0) throw fail(`${at}: there is no signal "${key}". Use a name or id: ${signals.map(s => s.id ?? s.name).join(', ')}.`, at);
    if (byId < 0 && named.length > 1) throw fail(`${at}: more than one signal is called "${key}". Give each an id and use that.`, at);
    const tick = Number(m[2]);
    if (tick > count) throw fail(`${at}: tick ${m[2]} is past the end of the diagram (${count}).`, at);
    return { signal: byId >= 0 ? byId : named[0]!, tick };
  };
  const arrows: Arrow[] = rawArrows.map((a, i) => {
    const at = `arrows[${i}]`;
    const r = rawArrow(a, at);
    if (r.place === 'bottom' && r.kind !== '<->') throw fail(`${at}: only a measure (kind <->) can be placed at the bottom.`, `${at}.place`);
    return { from: point(r.from, at), to: point(r.to, at), kind: r.kind, text: r.text, place: r.place };
  });

  // Regions, marks and the legend.
  const rawRegions = raw.regions ?? [];
  if (!Array.isArray(rawRegions)) throw fail('regions must be a list.', 'regions');
  if (rawRegions.length > LIMITS.regions) throw fail(`A timing diagram can have at most ${LIMITS.regions} regions.`, 'regions');
  const REGION_ORDER = [5, 0, 1, 3, 4, 2, 6, 7];            // butter, sky, mint, rose, lilac, ... each region takes the next in turn
  const regions: Region[] = rawRegions.map((v, i) => {
    const at = `regions[${i}]`;
    let from: unknown, to: unknown, label: unknown, color: unknown;
    if (typeof v === 'string') {
      const m = /^\s*(\d+(?:\.\d+)?)\s*\.\.\s*(\d+(?:\.\d+)?)\s*(?::\s*(.*?))?\s*$/.exec(v);
      if (!m) throw fail(`${at}: "${v}" is not a region. Write it like 1..3: SETUP.`, at);
      [from, to, label] = [Number(m[1]), Number(m[2]), m[3]];
    } else if (isObj(v)) {
      only(v, keyNames('region'), at);
      [from, to, label, color] = [v.from, v.to, v.text, v.color];
    } else throw fail(`${at} must be a line like "1..3: SETUP", or a set of settings (from, to, text, color).`, at);
    const a = numberIn(from, 0, count, `${at}.from`), b = numberIn(to, 0, count, `${at}.to`);
    if (b <= a) throw fail(`${at} ends before it starts.`, at);
    return {
      from: a, to: b,
      text: label === undefined || label === '' ? '' : text(label, `${at}.text`, 80),
      paint: color === undefined ? { palette: REGION_ORDER[i % REGION_ORDER.length]! } : paintOf(color, `${at}.color`),
    };
  });
  const rawMarks = raw.marks ?? [];
  if (!Array.isArray(rawMarks)) throw fail('marks must be a list.', 'marks');
  if (rawMarks.length > LIMITS.marks) throw fail(`A timing diagram can have at most ${LIMITS.marks} marks.`, 'marks');
  const PEACH: Paint = { palette: 2 };
  const marks: Mark[] = rawMarks.map((v, i) => {
    const at = `marks[${i}]`;
    if (typeof v === 'string') return { at: point(v, at), paint: PEACH };
    if (!isObj(v)) throw fail(`${at} must be a point like "clk@1.5", or a set of settings (at, color).`, at);
    only(v, keyNames('mark'), at);
    if (typeof v.at !== 'string') throw fail(`${at} needs "at", a point like clk@1.5.`, at);
    return { at: point(v.at, at), paint: v.color === undefined ? PEACH : paintOf(v.color, `${at}.color`) };
  });
  const rawLegend = raw.legend ?? [];
  if (!Array.isArray(rawLegend)) throw fail('legend must be a list.', 'legend');
  if (rawLegend.length > LIMITS.legend) throw fail(`A legend can have at most ${LIMITS.legend} items.`, 'legend');
  const legend: LegendItem[] = rawLegend.map((v, i) => {
    const at = `legend[${i}]`;
    if (typeof v === 'string') return { text: text(v, at, 120), swatch: null };
    if (!isObj(v)) throw fail(`${at} must be some text, or a set of settings (text, mark, region).`, at);
    only(v, keyNames('legend'), at);
    if (v.mark !== undefined && v.region !== undefined) throw fail(`${at} can have a mark or a region, not both.`, at);
    let swatch: LegendItem['swatch'] = null;
    if (v.mark !== undefined) swatch = { kind: 'mark', paint: v.mark === true ? PEACH : paintOf(v.mark, `${at}.mark`) };
    else if (v.region !== undefined) swatch = { kind: 'region', paint: paintOf(v.region, `${at}.region`) };
    return { text: text(v.text, `${at}.text`, 120), swatch };
  });

  return {
    title: raw.title === undefined ? '' : text(raw.title, 'title', 160),
    id: raw.id === undefined ? '' : token(raw.id, 'id', 'It is for exporting.'),
    header: raw.header === undefined ? '' : text(raw.header, 'header', 160),
    footer: raw.footer === undefined ? '' : text(raw.footer, 'footer', 160),
    ticks: count,
    numbers: flag(raw.numbers, 'numbers'),
    first: raw.first === undefined ? 0 : numberIn(raw.first, -10000, 10000, 'first'),
    grid: raw.grid === undefined ? 'none' : oneOf(raw.grid, GRIDS, 'grid'),
    signals, groups, arrows, regions, marks, legend, style, types,
  };
}

function flag(v: unknown, where: string): boolean {
  if (v === undefined || v === false) return false;
  if (v === true) return true;
  throw fail(`${where} must be true or false.`, where);
}

/**
 * A font name or list. It becomes an attribute of the drawing, and in a file it may be read as CSS, so only the characters
 * of font names are allowed: no `;`, braces, brackets, backslashes, or `url(`.
 */
function fontFamily(v: unknown): string {
  const s = text(v, 'style.font', 100);
  if (!/^[\w ,.'"-]+$/.test(s)) throw fail('style.font may have only letters, digits, spaces, commas, dots, quotes and hyphens, such as "Inter, sans-serif".', 'style.font');
  return s;
}

function fontWeight(v: unknown): number {
  const w = v === 'normal' ? 400 : v === 'bold' ? 700 : v;
  if (typeof w !== 'number' || ![400, 500, 600, 700].includes(w)) throw fail('style.font-weight must be 400, 500, 600 or 700 (or normal or bold).', 'style.font-weight');
  return w;
}

function parseColors(v: unknown): Map<string, Paint> {
  const out = new Map<string, Paint>();
  if (v === undefined) return out;
  if (!isObj(v)) throw fail('style.colors must be a set of type: colour pairs, like { control: mint }.', 'style');
  for (const [name, c] of Object.entries(v)) out.set(name, paintOf(c, `style.colors.${name}`));
  return out;
}

function parseStyle(v: unknown): Style {
  const base: Style = { palette: 'pastel', lineWidth: 1.6, arrowWidth: 1.2, gridWidth: 1, fontSize: 12, font: null, fontWeight: 500, slope: 0.12, rowHeight: 34, tickWidth: 44, busFill: 'tint', busEnds: 'angled' };
  if (v === undefined) return base;
  if (!isObj(v)) throw fail('style must be a set of settings (palette, colors, line-width, ...).', 'style');
  only(v, keyNames('style'), 'style');
  return {
    palette: v.palette === undefined ? base.palette : oneOf(v.palette, PALETTES, 'style.palette'),
    lineWidth: v['line-width'] === undefined ? base.lineWidth : numberIn(v['line-width'], 1, 4, 'style.line-width'),
    arrowWidth: v['arrow-width'] === undefined ? base.arrowWidth : numberIn(v['arrow-width'], 0.5, 4, 'style.arrow-width'),
    gridWidth: v['grid-width'] === undefined ? base.gridWidth : numberIn(v['grid-width'], 0.5, 3, 'style.grid-width'),
    fontSize: v['font-size'] === undefined ? base.fontSize : numberIn(v['font-size'], 8, 24, 'style.font-size'),
    font: v.font === undefined ? null : fontFamily(v.font),
    fontWeight: v['font-weight'] === undefined ? base.fontWeight : fontWeight(v['font-weight']),
    slope: v.slope === undefined ? base.slope : numberIn(v.slope, 0, 0.5, 'style.slope'),
    rowHeight: v['row-height'] === undefined ? base.rowHeight : numberIn(v['row-height'], 24, 80, 'style.row-height'),
    tickWidth: v['tick-width'] === undefined ? base.tickWidth : numberIn(v['tick-width'], 16, 120, 'style.tick-width'),
    busFill: v['bus-fill'] === undefined ? base.busFill : oneOf(v['bus-fill'], BUS_FILLS, 'style.bus-fill'),
    busEnds: v['bus-ends'] === undefined ? base.busEnds : oneOf(v['bus-ends'], BUS_ENDS, 'style.bus-ends'),
  };
}

/** Reads the YAML inside a ```timing block. Throws TimingError for anything an author can fix. */
export function parseTiming(source: string): Timing {
  if (source.length > LIMITS.bytes) throw new TimelineError(`The timing diagram is larger than ${LIMITS.bytes / 1024} KB.`);
  const doc = parseDocument(source, { version: '1.2', schema: 'core', uniqueKeys: true });
  if (doc.errors.length) {
    const e = doc.errors[0]!;
    throw new TimelineError(e.message.split('\n')[0]!, e.linePos?.[0]?.line);
  }
  let raw: unknown;
  try { raw = doc.toJS({ maxAliasCount: 0 }); } catch { throw new TimelineError('YAML aliases (&, *) are not allowed in a timing diagram.'); }
  try {
    return build(raw);
  } catch (e) {
    if (e instanceof TimelineError && e.path && e.line === undefined) locate(doc, source, e);
    throw e;
  }
}

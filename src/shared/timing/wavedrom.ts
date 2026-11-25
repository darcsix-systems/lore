import { parse } from 'yaml';
import { parseTiming } from './spec.ts';
import { convertAssign } from '../logic/assign.ts';

/** What a WaveDrom diagram became: the text of a `timing` block, and what could not be carried across. */
export interface Converted { yaml: string; warnings: string[]; /** The kind of block the text is, when it is not a `timing` block. */ block?: string }

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A string as a double-quoted YAML scalar. JSON strings are YAML strings. */
const q = (s: string) => JSON.stringify(s);

/** The text of a WaveDrom heading, which may be a string or a nested list of markup (`['tspan', {...}, 'text']`). */
function plainText(v: unknown): string {
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) return v.filter(x => !isObj(x)).map((x, i) => (i === 0 && typeof x === 'string' && /^[a-z]+$/.test(x) ? '' : plainText(x))).join('').trim();
  return '';
}

/** A bus label as one entry of a wave. Brackets inside it are kept when they balance one level deep, and turned into parentheses otherwise. */
function busLabel(label: string): string {
  const clean = label.replace(/[\u0000-\u001f]/g, ' ').trim();
  const ok = /^(?:[^[\]]|\[[^[\]]*\])*$/.test(clean);
  return `[${ok ? clean : clean.replace(/\[/g, '(').replace(/\]/g, ')')}]`;
}

interface SignalOut { name: string; id?: string; wave: string; phase: number; nodes: Array<[string, number]>; line: string }

const SAME = new Set(['0', '1', 'x', 'z', '.', '|', 'p', 'n']);

/**
 * Reads WaveDrom's JSON (or the looser JavaScript object notation it accepts, since YAML reads that too) and writes the
 * `timing` block that says the same. Only what a timing diagram can say is carried across; the rest is reported.
 */
export function convertWaveDrom(source: string): Converted {
  const warnings: string[] = [];
  const warn = (m: string) => { if (!warnings.includes(m)) warnings.push(m); };
  let raw: unknown;
  try { raw = parse(source, { maxAliasCount: 0 }); } catch (e) { throw new Error(`This is not WaveDrom JSON: ${(e as Error).message.split('\n')[0]}`); }
  if (!isObj(raw)) throw new Error('A WaveDrom diagram is an object with a "signal" list.');
  if (isObj(raw) && raw.assign !== undefined && raw.signal === undefined && raw.reg === undefined) {
    // A logic diagram: gates drawn from expressions.
    const done = convertAssign(raw.assign, warn);
    for (const k of Object.keys(raw)) if (k !== 'assign') warn(`"${k}" is not carried across.`);
    return { yaml: done.yaml, warnings, block: done.block };
  }
  if (raw.reg !== undefined || raw.assign !== undefined || raw.signal === undefined) {
    throw new Error(raw.reg !== undefined ? 'This is a WaveDrom register diagram ("reg"). Use lore import-bitfield for it.' : raw.assign !== undefined ? 'This mixes a logic diagram ("assign") with other parts, which cannot be converted together.' : 'A WaveDrom diagram is an object with a "signal" list.');
  }
  if (!Array.isArray(raw.signal)) throw new Error('"signal" must be a list.');

  const outs: SignalOut[] = [];
  const early: Array<[string, number]> = [];   // node markers that came before any signal

  // Two signals with one name cannot be told apart by an arrow, so each of them gets an id to be named by.
  const seen = new Map<string, number>();
  const count = (items: unknown[]): void => {
    for (const it of items) {
      if (Array.isArray(it)) count(it.slice(1));
      else if (isObj(it) && typeof it.name === 'string' && it.name.trim() && typeof it.wave === 'string' && it.wave) seen.set(it.name, (seen.get(it.name) ?? 0) + 1);
    }
  };
  count(raw.signal);

  /** One signal, or null when it cannot be carried across. */
  const one = (s: unknown): SignalOut | null => {
    if (isObj(s) && Object.keys(s).length === 0) { warn('Blank spacer lines are left out.'); return null; }
    if (!isObj(s)) { warn('An entry that is not a signal was left out.'); return null; }
    const name = typeof s.name === 'string' && s.name.trim() ? s.name : '';
    if (!name) warn('A signal with no name is named "·".');
    const wave = typeof s.wave === 'string' ? s.wave : '';
    if (!wave) {
      // A line of only `node` letters is invisible in WaveDrom and exists to anchor arrows; here those points sit on the signal above it.
      const marks = typeof s.node === 'string' ? [...s.node].flatMap((c, i): Array<[string, number]> => (c !== '.' && c !== ' ' ? [[c, i - (typeof s.phase === 'number' ? s.phase : 0)]] : [])) : [];
      if (marks.length) {
        warn('A line with only node markers is drawn without a signal: its markers sit on the signal above it (or below, if none is above).');
        const target = outs[outs.length - 1];
        if (target) target.nodes.push(...marks); else early.push(...marks);
      } else warn(`Signal "${name || '·'}" has no wave and was left out.`);
      return null;
    }
    const data: string[] = Array.isArray(s.data) ? s.data.map(String) : typeof s.data === 'string' ? s.data.split(/\s+/).filter(Boolean) : [];
    const chars = [...wave];
    // WaveDrom shifts a wave left by `phase`; a timing diagram can only delay one, so the part before 0 is cut off.
    const phase = typeof s.phase === 'number' ? s.phase : 0;
    if (phase < 0) warn(`Signal "${name}": a negative phase is not carried across.`);
    const dropped = phase > 0 ? Math.ceil(phase) : 0;
    const delay = phase > 0 ? dropped - phase : 0;
    if (phase > 0 && delay !== 0) warn(`Signal "${name}": a phase of ${phase} cuts off the part of its first tick that comes before the start.`);
    if (s.period !== undefined && s.period !== 1) warn(`Signal "${name}": "period" is not carried across.`);

    const toks: string[] = [];
    let used = 0;
    chars.forEach((c, i) => {
      let t: string | null = null;
      if (SAME.has(c)) t = c;
      else if (c === 'P') t = 'p';
      else if (c === 'N') t = 'n';
      else if (c === 'h' || c === 'H') t = '1';
      else if (c === 'l' || c === 'L') t = '0';
      else if (c === 'u') { t = '1'; warn('Pull-up (u) is drawn as high (1).'); }
      else if (c === 'd') { t = '0'; warn('Pull-down (d) is drawn as low (0).'); }
      else if (c === '=' || (c >= '2' && c <= '9')) {
        if (c !== '=') warn('Coloured bus values (2 to 9) are drawn as one bus colour.');
        const label = data[used++];
        t = label === undefined || label === '' ? '=' : busLabel(label);
      } else { t = '.'; warn(`The wave character "${c}" is not carried across and is drawn as a hold (.).`); }
      if (i === 0 && (t === '.' || t === '|')) t = 'x';
      toks.push(t);
    });
    const kept = toks.slice(dropped);
    if (!kept.length) { warn(`Signal "${name}" is shorter than its phase and was left out.`); return null; }
    if (kept[0] === '.' || kept[0] === '|') kept[0] = 'x';

    const nodes: Array<[string, number]> = [];
    if (typeof s.node === 'string') [...s.node].forEach((c, i) => { if (c !== '.' && c !== ' ') nodes.push([c, i - phase]); });
    const id = (seen.get(name) ?? 0) > 1 ? `s${outs.length + 1}` : undefined;
    const parts = [...(id ? [`id: ${id}`] : []), `name: ${q(name || '·')}`, `wave: ${q(kept.join(' '))}`];
    if (delay > 0) parts.push(`phase: ${delay}`);
    const made: SignalOut = { name: name || '·', id, wave: kept.join(' '), phase: delay, nodes, line: `{ ${parts.join(', ')} }` };
    outs.push(made);
    if (early.length) { made.nodes.push(...early); early.length = 0; }
    return made;
  };

  // Signals, with groups ("[name, signal, signal, ...]"): a group's name is its first entry. Groups inside groups are flattened.
  const out: string[] = [];
  const emit = (items: unknown[], depth: number): void => {
    for (const item of items) {
      if (Array.isArray(item)) {
        const [first, ...rest] = item;
        const gname = typeof first === 'string' ? first : plainText(first);
        if (depth > 0) { warn('Groups inside groups are flattened into the outer group.'); emit(rest, depth); continue; }
        const before = outs.length;
        const bodyStart = out.length;
        emit(rest, depth + 1);
        if (outs.length === before) { out.length = bodyStart; continue; }
        out.splice(bodyStart, 0, `  - group: ${q(gname || 'Group')}`, '    signals:');
      } else {
        const made = one(item);
        if (made) out.push(depth > 0 ? `      - ${made.line}` : `  - ${made.line}`);
      }
    }
  };
  emit(raw.signal, 0);
  if (!outs.length) throw new Error('This diagram has no signals with a wave.');

  // Edges ("a->b text") join the places marked with `node` letters.
  const nodeAt = new Map<string, { signal: SignalOut; tick: number }>();
  for (const s of outs) for (const [c, tick] of s.nodes) nodeAt.set(c, { signal: s, tick: Math.max(0, tick) });
  const arrows: string[] = [];
  const edges = Array.isArray(raw.edge) ? raw.edge : raw.edge === undefined ? [] : (warn('"edge" must be a list; it was left out.'), []);
  for (const e of edges) {
    const m = typeof e === 'string' ? /^\s*(\S)([-~<>|+]+)(\S)\s*(.*)$/.exec(e) : null;
    if (!m) { warn(`The edge ${JSON.stringify(e)} was not understood and was left out.`); continue; }
    const [, a, shape, b, text] = m as unknown as [string, string, string, string, string];
    const from = nodeAt.get(a), to = nodeAt.get(b);
    if (!from || !to) { warn(`The edge ${JSON.stringify(e)} names a node that no signal marks and was left out.`); continue; }
    let kind = '->';
    if (/\|/.test(shape)) warn('Edges with a bar (-|, |->, -|-) are drawn as straight lines or arrows.');
    if (shape === '+') { kind = '<->'; warn('An edge with + (a line with a bar at each end) is drawn as a measure with an arrowhead at each end.'); }
    else if (shape === '<->' || shape === '<~>') kind = '<->';
    else if (shape.includes('~') && shape.includes('>')) kind = '~>';
    else if (!shape.includes('>')) kind = '-';
    // The edge is written by signal name; a name used twice cannot say which, so those edges say where in the list.
    const ref = (p: { signal: SignalOut; tick: number }) => `${p.signal.id ?? p.signal.name}@${p.tick}`;
    const item = `  - { from: ${q(ref(from))}, to: ${q(ref(to))}${kind === '->' ? '' : `, kind: ${q(kind)}`}${text ? `, text: ${q(text.trim())}` : ''} }`;
    arrows.push(item);
  }

  const head = isObj(raw.head) ? raw.head : {};
  const foot = isObj(raw.foot) ? raw.foot : {};
  const title = plainText(head.text), footer = plainText(foot.text);
  const header: string[] = [];
  if (title) header.push(`title: ${q(title)}`);
  if (footer) header.push(`footer: ${q(footer)}`);
  if (head.tick !== undefined || head.tock !== undefined || foot.tick !== undefined || foot.tock !== undefined) {
    header.push('numbers: true');
    const first = head.tick ?? head.tock ?? foot.tick ?? foot.tock;
    if (typeof first === 'number' && first !== 0) header.push(`first: ${first}`);
    if (foot.tick !== undefined || foot.tock !== undefined) warn('Tick numbers at the foot are shown at the top.');
  }
  if (isObj(raw.config)) {
    if (typeof raw.config.hscale === 'number' && raw.config.hscale > 1) header.push(`style: { tick-width: ${Math.min(120, Math.round(44 * raw.config.hscale))} }`);
    if (raw.config.skin !== undefined && raw.config.skin !== 'default') warn('Skins are not carried across.');
  }
  for (const k of Object.keys(raw)) if (!['signal', 'head', 'foot', 'edge', 'config'].includes(k)) warn(`"${k}" is not carried across.`);

  const yaml = [...header, 'signals:', ...out, ...(arrows.length ? ['arrows:', ...arrows] : [])].join('\n') + '\n';
  // The result must be a timing diagram that reads: if it does not, say so rather than hand over something that fails later.
  try { parseTiming(yaml); } catch (e) { warn(`The result does not read as a timing diagram yet: ${(e as Error).message}`); }
  return { yaml, warnings };
}

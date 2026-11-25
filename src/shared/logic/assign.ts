import { parseLogic } from './spec.ts';

/** What a WaveDrom `assign` diagram became: the text of a `logic` block, and what could not be carried across. */
export interface ConvertedLogic { yaml: string; warnings: string[]; block: 'logic' }

type Expr = string | number | unknown[];

const q = (s: string) => JSON.stringify(s);

/** WaveDrom's operators and the gates that say the same. `invert` is for the gates drawn with a bubble, which a wide one builds from a plain gate. */
const GATE: Record<string, { kind: string; plain?: string } | undefined> = {
  '&': { kind: 'and' }, '|': { kind: 'or' }, '^': { kind: 'xor' },
  '~&': { kind: 'nand', plain: 'and' }, '~|': { kind: 'nor', plain: 'or' }, '~^': { kind: 'xnor', plain: 'xor' },
  '~': { kind: 'not' }, '=': { kind: 'buf' },
  // WaveDrom also takes the names of the gates, in any case.
  and: { kind: 'and' }, or: { kind: 'or' }, xor: { kind: 'xor' }, nand: { kind: 'nand', plain: 'and' }, nor: { kind: 'nor', plain: 'or' }, xnor: { kind: 'xnor', plain: 'xor' },
  not: { kind: 'not' }, inv: { kind: 'not' }, buf: { kind: 'buf' },
};
const MAX_INPUTS = 8;

/**
 * Reads WaveDrom's logic diagram (`{ assign: [["z", ["&", "a", ["~", "b"]]], ...] }`) and writes the `logic` block that says the same:
 * each name that is only read becomes an input, each name that is assigned an output (or a wire into the next expression when
 * another expression reads it), and each operator a gate. Only what the gates can say is carried across; the rest is reported.
 */
export function convertAssign(list: unknown, warn: (m: string) => void): ConvertedLogic {
  if (!Array.isArray(list) || list.length === 0) throw new Error('"assign" must be a list of [name, expression] pairs.');
  const parts: string[] = [], wires: string[] = [];
  let gates = 0, inputs = 0, outputs = 0;
  const inputOf = new Map<string, string>();            // a name that is read, to the id of its input
  const driver = new Map<string, string>();             // a name that is assigned, to the id of the part that drives it
  const outputNames = new Set<string>();

  // A name that one assignment gives and another reads is a wire between them, so the readers are found first.
  const assigned = new Set<string>();
  for (const item of list) if (Array.isArray(item) && typeof item[0] === 'string') assigned.add(item[0]);

  const part = (id: string, kind: string, extra = '') => { parts.push(`  - { id: ${id}, kind: ${kind}${extra} }`); return id; };

  /** Draws an expression and returns the id of the part whose output it is. */
  const build = (e: Expr): string | null => {
    if (typeof e === 'string' || typeof e === 'number') {
      const name = String(e);
      if (name === '...') return null;
      const known = driver.get(name);
      if (known) return known;
      let id = inputOf.get(name);
      if (!id) { id = part(`in${++inputs}`, 'input', `, name: ${q(name)}`); inputOf.set(name, id); }
      return id;
    }
    if (!Array.isArray(e) || typeof e[0] !== 'string') { warn('An expression that is not a name or an operator with inputs was left out.'); return null; }
    const [op, ...rest] = e as [string, ...Expr[]];
    const kids: string[] = [];
    for (const r of rest) {
      if (r === '...') { warn('An ellipsis ("...") stands for terms that repeat; it was left out, so the gate shows only the terms written.'); continue; }
      const k = build(r);
      if (k) kids.push(k);
    }
    const spec = GATE[op] ?? GATE[op.toLowerCase()];
    if (!spec) {
      // An operator with no gate of its own is a generic block, named for the operator, with the inputs in order.
      warn(`The operator "${op}" has no gate here and is drawn as a block named "${op}".`);
      const id = part(`g${++gates}`, 'block', `, name: ${q(op)}, inputs: [${kids.map((_, i) => `in${i + 1}`).join(', ')}], outputs: [y]`);
      kids.forEach((k, i) => wires.push(`${k} -> ${id}.in${i + 1}`));
      return id;
    }
    if (spec.kind === 'not' || spec.kind === 'buf') {
      if (kids.length !== 1) warn(`"${op}" takes one input, and ${kids.length} were given; only the first is used.`);
      const id = part(`g${++gates}`, spec.kind);
      if (kids[0]) wires.push(`${kids[0]} -> ${id}`);
      return id;
    }
    // Gates take 2 to 8 inputs: a single input is passed through (inverted for the inverting gates), and a wide one is built in stages.
    let level = kids;
    if (level.length === 0) return null;
    const plain = spec.plain ?? spec.kind;
    const stage = (ids: string[], kind: string) => {
      const id = part(`g${++gates}`, kind, ids.length > 2 ? `, inputs: ${ids.length}` : '');
      for (const k of ids) wires.push(`${k} -> ${id}`);
      return id;
    };
    if (level.length === 1) {
      if (!spec.plain) return level[0]!;
      const id = part(`g${++gates}`, 'not'); wires.push(`${level[0]} -> ${id}`); return id;
    }
    if (level.length > MAX_INPUTS) {
      warn(`A "${op}" of ${level.length} terms is built from several gates, since a gate has at most ${MAX_INPUTS} inputs.`);
      while (level.length > MAX_INPUTS) {
        const next: string[] = [];
        for (let i = 0; i < level.length; i += MAX_INPUTS) { const group = level.slice(i, i + MAX_INPUTS); next.push(group.length === 1 ? group[0]! : stage(group, plain)); }
        level = next;
      }
    }
    return stage(level, spec.kind);
  };

  for (const item of list) {
    if (!Array.isArray(item) || item.length < 2 || typeof item[0] !== 'string') { warn('An entry that is not [name, expression] was left out.'); continue; }
    const [name, expr] = item as [string, Expr, ...unknown[]];
    if (item.length > 2) warn(`Extra items after the expression of "${name}" were left out.`);
    const root = build(expr);
    if (!root) { warn(`The assignment to "${name}" has nothing to draw and was left out.`); continue; }
    driver.set(name, root);
    // Every name is an output of the design, unless another assignment reads it (a name used in two places is a wire, still shown as an output).
    const out = part(`out${++outputs}`, 'output', `, name: ${q(name)}`);
    wires.push(`${root} -> ${out}`);
    outputNames.add(name);
  }
  if (!parts.length) throw new Error('This diagram has nothing to draw.');
  if (assigned.size && [...outputNames].some(n => inputOf.has(n))) warn('A name that is both read and assigned is drawn as an output, and the readers of it are connected to its driver only when it was assigned first.');

  const yaml = ['parts:', ...parts, 'wires:', ...wires.map(w => `  - ${w}`)].join('\n') + '\n';
  // The result must be a diagram that reads: if it does not, say so rather than hand over something that fails later.
  try { parseLogic(yaml); } catch (e) { warn(`The result does not read as a logic diagram yet: ${(e as Error).message}`); }
  return { yaml, warnings: [], block: 'logic' };
}

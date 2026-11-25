import type { Element, ElementContent } from 'hast';
import { TimelineError } from '../../../shared/timeline/spec.ts';
import { hex, parseRegmap } from '../../../shared/regmap/spec.ts';
import type { RegEntry, Regmap } from '../../../shared/regmap/spec.ts';
import type { Field } from '../../../shared/register/spec.ts';
import { forPrint } from '../register/index.ts';
import { drawRegister } from '../register/draw.ts';
import { timelineKey } from '../timeline/index.ts';
import type { TimelineEntry } from '../types.ts';

export type Block = { ok: true; element: Element; warnings: string[] } | { ok: false; error: TimelineError };

type Prop = string | number | boolean | string[] | undefined;
/** Built as a syntax tree, never a string, so nothing a document says can become markup. */
const el = (tagName: string, properties: Record<string, Prop> = {}, children: ElementContent[] = []): Element => {
  const clean: Element['properties'] = {};
  for (const [k, v] of Object.entries(properties)) if (v !== undefined) clean[k] = v;
  return { type: 'element', tagName, properties: clean, children };
};
const txt = (value: string): ElementContent => ({ type: 'text', value });
const cell = (tag: 'td' | 'th', children: ElementContent[], className?: string) => el(tag, { className: className ? [className] : undefined }, children);
const row = (cells: Element[]) => el('tr', {}, cells);

const resetText = (v: bigint | null, width: number) => (v === null ? '' : width === 1 ? v.toString() : hex(v, Math.ceil(width / 4)));
const fieldReset = (f: Field) => (f.value === null ? '' : f.width === 1 ? f.value : hex(BigInt(`0b${f.value}`), Math.ceil(f.width / 4)));
const bitsText = (f: Field) => (f.width === 1 ? String(f.lo) : `${f.lo + f.width - 1}:${f.lo}`);

/** The table of registers, then each register that has fields as a diagram and a table of its fields. */
function drawRegmap(m: Regmap, uid: string, print: boolean): Element {
  const addr = (r: RegEntry) => hex((m.base ?? 0n) + r.offset, m.digits);
  const anchor = (r: RegEntry) => `${uid}-${r.slug}`;
  const drawn = (r: RegEntry) => m.diagrams && r.register !== null;

  const summary = el('table', { className: ['regmap-table'] }, [
    el('thead', {}, [row(['th', 'th', 'th', 'th', 'th'].map((t, i) => cell('th', [txt([m.base === null ? 'Offset' : 'Address', 'Name', 'Reset', 'Access', 'Description'][i]!)])))]),
    el('tbody', {}, m.registers.map(r => row([
      cell('td', [txt(addr(r))], 'regmap-num'),
      cell('td', [drawn(r) ? el('a', { href: `#${anchor(r)}` }, [txt(r.name)]) : txt(r.name)], 'regmap-name'),
      cell('td', [txt(resetText(r.reset, r.width))], 'regmap-num'),
      cell('td', [txt(r.access)]),
      cell('td', [txt(r.desc)]),
    ]))),
  ]);

  const sections: Element[] = [];
  for (const r of m.registers) {
    if (!drawn(r)) continue;
    const reg = print ? forPrint(r.register!) : r.register!;
    const svg = drawRegister(reg, `${uid}-${r.slug}`, r.name);
    // A field is listed from the top bit down, as the diagram reads; reserved bits without a name are one row too.
    const fields = [...reg.fields].reverse();
    sections.push(el('section', { className: ['regmap-reg'], id: anchor(r) }, [
      el('div', { className: ['regmap-reg-title'] }, [el('span', { className: ['regmap-reg-name'] }, [txt(r.name)]), txt(' '), el('span', { className: ['regmap-reg-addr'] }, [txt(addr(r))])]),
      ...(r.desc ? [el('p', { className: ['regmap-desc'] }, [txt(r.desc)])] : []),
      el('div', { className: ['register', `tm-${reg.style.palette}`] }, [svg]),
      el('table', { className: ['regmap-fields'] }, [
        el('thead', {}, [row(['Bits', 'Name', 'Access', 'Reset', 'Description'].map(h => cell('th', [txt(h)])))]),
        el('tbody', {}, fields.map(f => row([
          cell('td', [txt(bitsText(f))], 'regmap-num'),
          cell('td', [txt(f.name || 'Reserved')], f.name ? 'regmap-name' : 'regmap-reserved'),
          cell('td', [txt(f.access)]),
          cell('td', [txt(fieldReset(f))], 'regmap-num'),
          cell('td', [txt(f.desc)]),
        ]))),
      ]),
    ]));
  }
  return el('div', { className: ['regmap'] }, [
    ...(m.title ? [el('div', { className: ['regmap-title'] }, [txt(m.title)])] : []),
    summary,
    ...sections,
  ]);
}

/** Draws one ```regmap block. `nth` numbers the blocks so the ids of two maps in a document do not meet. */
export function drawRegmapBlock(source: string, nth: number, entries?: TimelineEntry[], print = false): Block {
  try {
    const m = parseRegmap(source);
    const element = drawRegmap(m, `regmap${nth}`, print);
    element.properties = { ...element.properties, dataRegmap: String(nth) };
    if (entries) entries[nth] = { source, id: '', title: m.title, key: timelineKey(source) };
    return { ok: true, element, warnings: m.warnings };
  } catch (e) {
    if (!(e instanceof TimelineError)) throw e;
    if (entries) entries[nth] = { source, id: '', title: '', key: timelineKey(source), error: e.message };
    return { ok: false, error: e };
  }
}

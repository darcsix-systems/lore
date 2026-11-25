import type { Element, ElementContent } from 'hast';
import type { Part } from '../../../shared/logic/spec.ts';
import { GATES } from '../../../shared/logic/vocab.ts';
import type { Side } from '../../../shared/logic/vocab.ts';

type Prop = string | number | boolean | string[] | undefined;
/** The drawing is built as a syntax tree, never as a string, so nothing a document says can become markup. */
export const el = (tagName: string, properties: Record<string, Prop> = {}, children: ElementContent[] = []): Element => {
  const clean: Element['properties'] = {};
  for (const [k, v] of Object.entries(properties)) if (v !== undefined) clean[k] = v;
  return { type: 'element', tagName, properties: clean, children };
};
export const txt = (value: string): ElementContent => ({ type: 'text', value });
export const n = (v: number) => Math.round(v * 100) / 100;
export const CHAR = 0.6;                       // the width of a character, in font sizes

/** Where a pin is, relative to the symbol's top left corner, and the side its wire leaves from. */
export interface PinAt { x: number; y: number; side: Side }

/** A symbol drawn at its own origin: its size, where its pins are, and the shapes (a `<g>` is moved into place by the caller). */
export interface Symbol { w: number; h: number; pins: Map<string, PinAt>; shapes: Element[] }

interface Ctx { u: number; f: number; fill: boolean; lw: number }

const label = (cls: string, x: number, y: number, s: string, extra: Record<string, Prop> = {}) => el('text', { className: [cls], x: n(x), y: n(y), dy: '.35em', ...extra }, [txt(s)]);
const path = (cls: string, d: string, extra: Record<string, Prop> = {}) => el('path', { className: [cls], d, ...extra });
/** An outline, with its tint behind it when the part has a colour. */
const body = (d: string, c: Ctx) => [...(c.fill ? [path('lg-tint', d)] : []), path('lg-body', d, { strokeWidth: c.lw })];

const upper = (s: string) => s.toUpperCase();

function gate(p: Part, c: Ctx): Symbol {
  const { u } = c;
  const inputs = p.pins.filter(x => x.dir === 'in');
  const pitch = u, h = Math.max(3, inputs.length + 1) * pitch, w = 3.4 * u;
  const bubble = ['nand', 'nor', 'xnor'].includes(p.kind);
  const kind = p.kind.replace(/^n(?=and|or)|^x?n?(?=or)/, '') as string;
  const orLike = p.kind.endsWith('or') && !['nand'].includes(p.kind);
  const pins = new Map<string, PinAt>();
  const shapes: Element[] = [];
  const depth = h * 0.12;                                       // how far the back of an OR is hollowed
  const backX = (y: number) => { const t = y / h; return 2 * t * (1 - t) * (2 * depth); };
  inputs.forEach((x, i) => { const y = (i + 1) * pitch; pins.set(x.name, { x: 0, y, side: 'left' }); });
  if (orLike) {
    const d = `M0 0C${n(w * 0.45)} 0 ${n(w * 0.8)} ${n(h * 0.2)} ${n(w)} ${n(h / 2)}C${n(w * 0.8)} ${n(h * 0.8)} ${n(w * 0.45)} ${n(h)} 0 ${n(h)}Q${n(depth * 2)} ${n(h / 2)} 0 0Z`;
    shapes.push(...body(d, c));
    if (p.kind === 'xor' || p.kind === 'xnor') shapes.push(path('lg-detail', `M${-u * 0.4} ${n(h)}Q${n(depth * 2 - u * 0.4)} ${n(h / 2)} ${-u * 0.4} 0`, { strokeWidth: c.lw }));
    inputs.forEach((x, i) => { const y = (i + 1) * pitch, bx = backX(y) - (p.kind === 'xor' || p.kind === 'xnor' ? u * 0.4 : 0); shapes.push(path('lg-wire', `M0 ${n(y)}H${n(Math.max(0, backX(y)))}`)); void bx; });
    if (p.kind === 'xor' || p.kind === 'xnor') inputs.forEach((x, i) => { const y = (i + 1) * pitch; pins.set(x.name, { x: -u * 0.4, y, side: 'left' }); shapes.push(path('lg-wire', `M${-u * 0.4} ${n(y)}H0`)); });
  } else {
    const r = h / 2, d = `M0 0H${n(w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(w - r)} ${n(h)}H0Z`;
    shapes.push(...body(d, c));
  }
  void kind;
  const out = w + (bubble ? c.u * 0.5 : 0);
  if (bubble) shapes.push(el('circle', { className: ['lg-bubble'], strokeWidth: c.lw, cx: n(w + c.u * 0.25), cy: n(h / 2), r: n(c.u * 0.25) }));
  pins.set('y', { x: out, y: h / 2, side: 'right' });
  shapes.push(label('lg-kind', w * 0.42, h / 2, p.kind === 'and' || p.kind === 'nand' ? '&' : p.kind === 'or' || p.kind === 'nor' ? '≥1' : '=1'));
  return { w: out, h, pins, shapes };
}

function inverter(p: Part, c: Ctx): Symbol {
  const { u } = c;
  const w = 2.4 * u, h = 2 * u, r = u * 0.25;
  const bub = p.kind === 'not';
  const shapes = [...body(`M0 0L${n(w)} ${n(h / 2)}L0 ${n(h)}Z`, c)];
  if (bub) shapes.push(el('circle', { className: ['lg-bubble'], strokeWidth: c.lw, cx: n(w + r), cy: n(h / 2), r: n(r) }));
  return { w: w + (bub ? 2 * r : 0), h, pins: new Map([['a', { x: 0, y: h / 2, side: 'left' }], ['y', { x: w + (bub ? 2 * r : 0), y: h / 2, side: 'right' }]]), shapes };
}

function mux(p: Part, c: Ctx): Symbol {
  const { u, f } = c;
  const isMux = p.kind === 'mux';
  const many = p.pins.filter(x => (isMux ? x.dir === 'in' && x.side === 'left' : x.dir === 'out'));
  const h = Math.max(3.5, many.length + 1.5) * u, w = 2.4 * u, k = h * 0.14;
  const d = isMux ? `M0 0L${n(w)} ${n(k)}V${n(h - k)}L0 ${n(h)}Z` : `M0 ${n(k)}L${n(w)} 0V${n(h)}L0 ${n(h - k)}Z`;
  const shapes = [...body(d, c)];
  const pins = new Map<string, PinAt>();
  const yAt = (i: number) => k + ((h - 2 * k) * (i + 0.5)) / many.length;
  const edge = (x: number) => (isMux ? k * (x / w) : k * (1 - x / w));
  many.forEach((x, i) => {
    const y = yAt(i);
    if (isMux) { pins.set(x.name, { x: 0, y, side: 'left' }); shapes.push(label('lg-pin', 4, y, String(i), { fontSize: n(9 * f) })); }
    else { pins.set(x.name, { x: w, y, side: 'right' }); shapes.push(label('lg-pin', w - 4, y, String(i), { textAnchor: 'end', fontSize: n(9 * f) })); }
  });
  if (isMux) pins.set('y', { x: w, y: h / 2, side: 'right' }); else pins.set('a', { x: 0, y: h / 2, side: 'left' });
  pins.set('s', { x: w / 2, y: h - edge(w / 2), side: 'bottom' });
  return { w, h, pins, shapes };
}

function alu(p: Part, c: Ctx): Symbol {
  const { u, f } = c;
  const w = 4.6 * u, h = 5 * u;
  const d = `M0 0L${n(w)} ${n(h * 0.2)}V${n(h * 0.8)}L0 ${n(h)}V${n(h * 0.58)}L${n(w * 0.16)} ${n(h / 2)}L0 ${n(h * 0.42)}Z`;
  const shapes = [...body(d, c)];
  const outs = p.pins.filter(x => x.dir === 'out');
  const pins = new Map<string, PinAt>([['a', { x: 0, y: h * 0.2, side: 'left' }], ['b', { x: 0, y: h * 0.8, side: 'left' }], ['op', { x: w / 2, y: h * 0.9, side: 'bottom' }]]);
  outs.forEach((x, i) => pins.set(x.name, { x: w, y: h * (0.5 + (i - (outs.length - 1) / 2) * 0.17), side: 'right' }));
  shapes.push(label('lg-kind', w * 0.4, h / 2, 'ALU'));
  outs.slice(1).forEach(x => { const q = pins.get(x.name)!; shapes.push(label('lg-pin', w - 4, q.y, x.name, { textAnchor: 'end', fontSize: n(9 * f) })); });
  return { w, h, pins, shapes };
}

/** A box with labelled pins: registers, memories, FIFOs and generic blocks. */
function box(p: Part, c: Ctx): Symbol {
  const { u, f } = c;
  const left = p.pins.filter(x => x.side === 'left'), right = p.pins.filter(x => x.side === 'right');
  const top = p.pins.filter(x => x.side === 'top'), bottom = p.pins.filter(x => x.side === 'bottom');
  const title = p.name || upper(p.kind);
  const pinChars = (xs: typeof left) => Math.max(0, ...xs.map(x => x.name.length));
  const rows = Math.max(left.length, right.length, 1);
  const header = 1.4 * u + p.notes.length * 11 * f;
  const w = Math.max(
    4 * u,
    title.length * CHAR * 12 * f + 1.6 * u,
    (pinChars(left) + pinChars(right)) * CHAR * 10 * f + 3 * u,
    Math.max(top.length, bottom.length) * 2.6 * u,
  );
  const h = header + rows * u + 0.6 * u;
  const shapes = [...body(`M0 0H${n(w)}V${n(h)}H0Z`, c)];
  const pins = new Map<string, PinAt>();
  const place = (xs: typeof left, side: 'left' | 'right') => xs.forEach((x, i) => {
    const y = header + (i + 0.5) * u;
    pins.set(x.name, { x: side === 'left' ? 0 : w, y, side });
    shapes.push(label('lg-pin', side === 'left' ? (x.clock ? 11 : 5) : w - 5, y, x.name, { textAnchor: side === 'left' ? 'start' : 'end', fontSize: n(10 * f) }));
    if (x.clock) shapes.push(path('lg-detail', `M0 ${n(y - 5)}L8 ${n(y)}L0 ${n(y + 5)}`, { strokeWidth: c.lw }));
  });
  place(left, 'left'); place(right, 'right');
  const across = (xs: typeof top, side: 'top' | 'bottom') => xs.forEach((x, i) => {
    const px = ((i + 0.5) * w) / xs.length, py = side === 'top' ? 0 : h;
    pins.set(x.name, { x: px, y: py, side });
    shapes.push(label('lg-pin', px, side === 'top' ? 9 * f : h - 9 * f, x.name, { textAnchor: 'middle', fontSize: n(10 * f) }));
  });
  across(top, 'top'); across(bottom, 'bottom');
  shapes.push(label('lg-title', w / 2, 0.7 * u, title, { textAnchor: 'middle' }));
  p.notes.forEach((t, i) => shapes.push(label('lg-note', w / 2, 1.3 * u + i * 11 * f, t, { textAnchor: 'middle' })));
  return { w, h, pins, shapes };
}

function flag(p: Part, c: Ctx): Symbol {
  const { u } = c;
  const name = p.name || p.id;
  const h = 1.8 * u, w = Math.max(3 * u, name.length * CHAR * 12 * c.f + 2.4 * u), tip = 0.6 * u;
  const input = p.kind === 'input';
  const d = input ? `M0 0H${n(w - tip)}L${n(w)} ${n(h / 2)}L${n(w - tip)} ${n(h)}H0Z` : `M0 ${n(h / 2)}L${n(tip)} 0H${n(w)}V${n(h)}H${n(tip)}Z`;
  const shapes = [...body(d, c), label('lg-title', input ? (w - tip) / 2 : (w + tip) / 2, h / 2, name, { textAnchor: 'middle' })];
  return { w, h, pins: new Map([[input ? 'out' : 'in', { x: input ? w : 0, y: h / 2, side: input ? 'right' : 'left' }]]), shapes };
}

function port(p: Part, c: Ctx): Symbol {
  const { u, f } = c;
  const name = p.name || p.id, r = 0.3 * u, h = 1.4 * u, w = name.length * CHAR * 11 * f + 2 * r + 0.8 * u;
  const out = p.dir !== 'out';                                // an input port is a source inside the module: its pin is on the right
  const cx = out ? w - r : r;
  const shapes = [el('circle', { className: ['lg-body', 'lg-port'], strokeWidth: c.lw, cx: n(cx), cy: n(h / 2), r: n(r) }), label('lg-pin', out ? cx - r - 4 : cx + r + 4, h / 2, name, { textAnchor: out ? 'end' : 'start', fontSize: n(11 * f) })];
  return { w, h, pins: new Map([[out ? 'out' : 'in', { x: out ? w : 0, y: h / 2, side: out ? 'right' : 'left' }]]), shapes };
}

/** The symbol of a part, at scale `scale` (one pin pitch is 18 units). A module is a frame and has none. */
export function symbolOf(p: Part, scale: number, fontScale: number, filled: boolean, lineWidth: number): Symbol {
  const c: Ctx = { u: 18 * scale, f: fontScale, fill: filled && p.paint !== null, lw: lineWidth };
  if ((GATES as readonly string[]).includes(p.kind)) return gate(p, c);
  switch (p.kind) {
    case 'not': case 'buf': return inverter(p, c);
    case 'mux': case 'demux': return mux(p, c);
    case 'alu': return alu(p, c);
    case 'input': case 'output': return flag(p, c);
    case 'port': return port(p, c);
    default: return box(p, c);
  }
}

import type { Element, ElementContent } from 'hast';
import { gapsOf, hexOf, sizeText } from '../../../shared/memory/spec.ts';
import type { Gap, Memory, Paint, Region } from '../../../shared/memory/spec.ts';

type Prop = string | number | boolean | string[] | undefined;

/** The drawing is built as a syntax tree, never as a string, so nothing a document says can become markup. */
const el = (tagName: string, properties: Record<string, Prop> = {}, children: ElementContent[] = []): Element => {
  const clean: Element['properties'] = {};
  for (const [k, v] of Object.entries(properties)) if (v !== undefined) clean[k] = v;
  return { type: 'element', tagName, properties: clean, children };
};
const txt = (value: string): ElementContent => ({ type: 'text', value });
const n = (v: number) => Math.round(v * 100) / 100;
const CHAR = 0.62;                          // the width of a character, in font sizes
const MONO = 0.6;

type Row = { kind: 'region'; region: Region; base: bigint; end: bigint } | { kind: 'gap'; gap: Gap; base: bigint; end: bigint };

const bytes = (n: bigint) => Math.log2(Number(n) || 1);

/** Draws a memory map. `uid` keeps the ids inside it apart from any other drawing on the page; `notes` collects text that did not fit. */
export function drawMemory(m: Memory, uid: string, label: string, notes: string[] = []): Element {
  const st = m.style, f = st.fontSize / 12;
  const PADX = 12;
  const ascending: Row[] = [];
  const gaps = m.gaps ? gapsOf(m) : [];
  m.regions.forEach((r, i) => {
    ascending.push({ kind: 'region', region: r, base: r.base, end: r.end });
    const g = gaps.find(x => x.base === r.end + 1n);
    if (g && i < m.regions.length - 1) ascending.push({ kind: 'gap', gap: g, base: g.base, end: g.end });
  });
  const rows = m.order === 'high-top' ? [...ascending].reverse() : ascending;

  // How tall each region is.
  const regionSizes = m.regions.map(r => r.size);
  const logs = regionSizes.map(bytes);
  const lmin = Math.min(...logs), lmax = Math.max(...logs);
  const biggest = Number(regionSizes.reduce((a, b) => (b > a ? b : a), 0n));
  const heightOf = (row: Row): number => {
    if (row.kind === 'gap') return 20 * f;
    const base = st.rowHeight;
    // Room for the name and the lines under it, whatever the scale says.
    const needed = row.region.attr.length ? 14 * f + row.region.attr.length * 12 * f + 12 * f : 0;
    let h = base;
    if (m.scale === 'log') h = base + (lmax === lmin ? 0 : (base * 2 * (bytes(row.region.size) - lmin)) / (lmax - lmin));
    else if (m.scale === 'linear') h = Math.max(base, (base * 6 * Number(row.region.size)) / (biggest || 1));
    return Math.max(h, needed);
  };

  const digits = Math.max(4, ...ascending.map(r => r.end.toString(16).length));
  const gutter = (digits + 2) * MONO * 11 * f + 8;
  const boxX = PADX + gutter, boxW = st.boxWidth;
  const width = boxX + boxW + PADX;

  let y = 10;
  const titleY = m.title ? (y += 18 * f, y) : 0; if (m.title) y += 10;

  const placed = rows.map(row => { const h = heightOf(row); const at = y; y += h; return { row, at, h }; });
  const height = y + 10;

  const defs: Element[] = [];
  const body: Element[] = [];
  if (m.title) body.push(el('text', { className: ['mm-title'], x: PADX, y: n(titleY) }, [txt(m.title)]));

  const paintProps = (p: Paint | null): Record<string, Prop> => ({
    className: ['mm-region', ...(p && 'palette' in p ? [`tm-c${p.palette}`] : [])],
    style: p && 'hex' in p ? `color:${p.hex}` : undefined,
  });
  const addr = (x: bigint) => hexOf(x, digits);
  const addresses = (at: number, h: number, base: bigint, end: bigint): Element[] => {
    const out: Element[] = [];
    out.push(el('text', { className: ['mm-addr'], x: n(boxX - 8), y: n(at + 10 * f) }, [txt(m.order === 'high-top' ? addr(end) : addr(base))]));
    if (h >= 30 * f) out.push(el('text', { className: ['mm-addr'], x: n(boxX - 8), y: n(at + h - 4) }, [txt(m.order === 'high-top' ? addr(base) : addr(end))]));
    return out;
  };

  placed.forEach(({ row, at, h }, i) => {
    if (row.kind === 'gap') {
      const clip = `${uid}-g${i}`;
      defs.push(el('clipPath', { id: clip }, [el('rect', { x: n(boxX), y: n(at), width: boxW, height: n(h) })]));
      const lines: string[] = [];
      for (let hx = boxX - h; hx < boxX + boxW; hx += 8) lines.push(`M${n(hx)} ${n(at + h)}L${n(hx + h)} ${n(at)}`);
      body.push(el('g', { className: ['mm-gap'] }, [
        el('path', { className: ['mm-hatch'], d: lines.join(''), clipPath: `url(#${clip})` }),
        el('rect', { className: ['mm-gap-box'], strokeWidth: n(st.lineWidth * 0.8), x: n(boxX), y: n(at), width: boxW, height: n(h) }),
        el('text', { className: ['mm-gap-text'], x: n(boxX + boxW / 2), y: n(at + h / 2), dy: '.35em' }, [txt(`unmapped, ${sizeText(row.gap.end - row.gap.base + 1n)}`)]),
        ...(h >= 18 * f ? [el('text', { className: ['mm-addr'], x: n(boxX - 8), y: n(at + h / 2), dy: '.35em' }, [txt(m.order === 'high-top' ? addr(row.end) : addr(row.base))])] : []),
      ]));
      return;
    }
    const r = row.region;
    const kids: Element[] = [el('title', {}, [txt(`${r.name}: ${hexOf(r.base)} to ${hexOf(r.end)}, ${sizeText(r.size)}`)])];
    if (r.paint !== null && st.fill !== 'none') kids.push(el('rect', { className: [st.fill === 'solid' ? 'mm-solid' : 'mm-tint'], x: n(boxX), y: n(at), width: boxW, height: n(h) }));
    kids.push(el('rect', { className: ['mm-box'], strokeWidth: st.lineWidth, x: n(boxX), y: n(at), width: boxW, height: n(h) }));
    const size = sizeText(r.size);
    const room = boxW - 20 - (size.length + 1) * CHAR * 11 * f;
    const fit = Math.floor(room / (CHAR * 12 * f));
    const cut = r.name.length > fit;
    if (cut) notes.push(`The region name ${r.name} is cut short: the box is too narrow for it. Widen it (style: { box-width }) or shorten the name.`);
    const lines = r.attr;
    const ny = at + h / 2 - (lines.length ? (lines.length * 12 * f) / 2 : 0);
    kids.push(el('text', { className: ['mm-name'], fontWeight: st.fontWeight, x: n(boxX + 10), y: n(ny), dy: '.35em' }, [
      ...(cut ? [el('title', {}, [txt(r.name)])] : []),
      txt(cut ? `${r.name.slice(0, Math.max(1, fit - 1))}…` : r.name),
    ]));
    lines.forEach((line, k) => kids.push(el('text', { className: ['mm-attr'], x: n(boxX + 10), y: n(ny + (k + 1) * 12 * f + 2 * f), dy: '.35em' }, [txt(line)])));
    kids.push(el('text', { className: ['mm-size'], x: n(boxX + boxW - 10), y: n(at + h / 2), dy: '.35em' }, [txt(size)]));
    kids.push(...addresses(at, h, row.base, row.end));
    body.push(el('g', paintProps(r.paint), kids));
  });

  const named = m.regions.map(r => r.name);
  const summary = `Memory map, ${m.regions.length} region${m.regions.length === 1 ? '' : 's'}: ${named.join(', ')}.`;
  return el('svg', {
    className: ['mm'], style: `max-width:${n(width)}px`, fontSize: n(st.fontSize), fontFamily: st.font ?? undefined,
    viewBox: `0 0 ${n(width)} ${n(height)}`, width: n(width), height: n(height),
    role: 'img', ariaLabel: label.replace(/[<>]/g, ''), xmlns: 'http://www.w3.org/2000/svg',
  }, [el('desc', {}, [txt(summary)]), el('defs', {}, defs), ...body]);
}

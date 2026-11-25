import type { Element, ElementContent } from 'hast';
import type { Field, Paint, Register } from '../../../shared/register/spec.ts';

type Prop = string | number | boolean | string[] | undefined;

/** The drawing is built as a syntax tree, never as a string, so nothing a document says can become markup. */
const el = (tagName: string, properties: Record<string, Prop> = {}, children: ElementContent[] = []): Element => {
  const clean: Element['properties'] = {};
  for (const [k, v] of Object.entries(properties)) if (v !== undefined) clean[k] = v;
  return { type: 'element', tagName, properties: clean, children };
};
const txt = (value: string): ElementContent => ({ type: 'text', value });
const n = (v: number) => Math.round(v * 100) / 100;
const NAME_CHAR = 0.66;                             // width of a character of a name, in font sizes: capitals are wide

/** The part of a field that falls in one lane. */
interface Seg { lane: number; a: number; z: number; left: number; right: number }

/** Draws a register. `uid` keeps the ids inside it apart from any other drawing on the page. */
export function drawRegister(r: Register, uid: string, label: string, notes: string[] = []): Element {
  const st = r.style;
  const BW = st.bitWidth, f = st.fontSize / 12;
  const bpl = r.bits / r.lanes;
  const PADX = 12;
  const W = bpl * BW;
  const width = PADX * 2 + W;
  const left = r.direction === 'msb-left';

  // Where each bit sits in a lane: the column counts from the left edge.
  const laneRange = (row: number) => { const lane = r.laneOrder === 'msb-top' ? row : r.lanes - 1 - row; return { lo: r.bits - (lane + 1) * bpl, hi: r.bits - lane * bpl - 1 }; };
  const colOf = (lane: number, bit: number) => { const { lo, hi } = laneRange(lane); return left ? hi - bit : bit - lo; };

  // The segments of each field, and the widest of them: the name and notes are written there.
  const segs = new Map<Field, Seg[]>();
  const home = new Map<Field, Seg>();
  for (const fld of r.fields) {
    const list: Seg[] = [];
    for (let lane = 0; lane < r.lanes; lane++) {
      const { lo, hi } = laneRange(lane);
      const a = Math.max(fld.lo, lo), z = Math.min(fld.lo + fld.width - 1, hi);
      if (a > z) continue;
      const c1 = colOf(lane, a), c2 = colOf(lane, z);
      list.push({ lane, a, z, left: PADX + Math.min(c1, c2) * BW, right: PADX + (Math.max(c1, c2) + 1) * BW });
    }
    segs.set(fld, list);
    home.set(fld, list.reduce((best, s) => (s.right - s.left > best.right - best.left ? s : best)));
  }

  // Vertical layout: title and header, then each lane from the top (the most significant bits).
  let y = 10;
  const titleY = r.title ? (y += 18 * f, y) : 0; if (r.title) y += 8;
  const headerY = r.header ? (y += 14 * f, y) : 0; if (r.header) y += 8;
  const NUM_ROW = r.numbers === 'none' ? 0 : 14 * f, ATTR_ROW = 13 * f, VAL_ROW = 16 * f;
  const size = 12 * f, fit = (room: number) => Math.floor(room / (size * NAME_CHAR));   // names are often capitals, which are wider than the average letter
  const lanes: Array<{ top: number; boxY: number; attrRows: number; valueRow: boolean; H: number }> = [];
  for (let lane = 0; lane < r.lanes; lane++) {
    let attrRows = 0, valueRow = false, H = st.rowHeight;
    for (const fld of r.fields) {
      const h = home.get(fld)!;
      if (h.lane === lane) {
        attrRows = Math.max(attrRows, fld.attr.length);
        // Without a row-height of the author's, a lane is as tall as its longest sideways name needs.
        if (!st.rowFixed && fld.rotate === 'auto' && fld.name.length > fit(h.right - h.left - 6)) H = Math.max(H, Math.min(120, Math.ceil(fld.name.length * size * NAME_CHAR) + 8));
      }
      if (fld.value !== null && segs.get(fld)!.some(s => s.lane === lane)) valueRow = true;
    }
    const top = y, boxY = top + NUM_ROW;
    lanes.push({ top, boxY, attrRows, valueRow, H });
    y = boxY + H + attrRows * ATTR_ROW + (valueRow ? VAL_ROW : 0) + (attrRows || valueRow ? 6 : 0) + st.laneGap;
  }
  y -= st.laneGap;
  const footerY = r.footer ? (y += 6 + 14 * f, y) : 0;
  const height = y + 10;

  const defs: Element[] = [];
  const body: Element[] = [];
  if (r.title) body.push(el('text', { className: ['rg-title'], x: PADX, y: n(titleY) }, [txt(r.title)]));
  if (r.header) body.push(el('text', { className: ['rg-header'], x: PADX, y: n(headerY) }, [txt(r.header)]));

  const paintProps = (p: Paint | null, reserved: boolean): Record<string, Prop> => {
    const cls = ['rg-field', ...(reserved ? ['rg-reserved'] : [])];
    if (p && 'palette' in p) cls.push(`tm-c${p.palette}`);
    return { className: cls, style: p && 'hex' in p ? `color:${p.hex}` : undefined };
  };

  r.fields.forEach((fld, fi) => {
    const mine = segs.get(fld)!, h = home.get(fld)!;
    const kids: Element[] = [el('title', {}, [txt(`${fld.name || 'reserved'}: bit${fld.width === 1 ? '' : 's'} ${fld.width === 1 ? fld.lo : `${fld.lo + fld.width - 1}:${fld.lo}`}`)])];
    const coloured = fld.paint !== null && !fld.reserved;
    for (const s of mine) {
      const L = lanes[s.lane]!;
      const x = s.left, w = s.right - s.left, top = L.boxY, H = L.H;
      if (fld.reserved) {
        const clip = `${uid}-r${fi}-${s.lane}`;
        defs.push(el('clipPath', { id: clip }, [el('rect', { x: n(x), y: n(top), width: n(w), height: H })]));
        const lines: string[] = [];
        for (let hx = x - H; hx < x + w; hx += 6) lines.push(`M${n(hx)} ${n(top + H)}L${n(hx + H)} ${n(top)}`);
        kids.push(el('path', { className: ['rg-hatch'], d: lines.join(''), clipPath: `url(#${clip})` }));
      } else if (coloured && st.fill !== 'none') kids.push(el('rect', { className: [st.fill === 'solid' ? 'rg-solid' : 'rg-tint'], x: n(x), y: n(top), width: n(w), height: H }));
      kids.push(el('rect', { className: ['rg-box'], strokeWidth: st.lineWidth, x: n(x), y: n(top), width: n(w), height: H }));
      if (st.bitTicks) {
        const ticks: string[] = [];
        for (let b = 1; b < s.z - s.a + 1; b++) { const tx = x + b * BW; ticks.push(`M${n(tx)} ${n(top)}v4M${n(tx)} ${n(top + H)}v-4`); }
        if (ticks.length) kids.push(el('path', { className: ['rg-tick'], strokeWidth: n(st.lineWidth * 0.6), d: ticks.join('') }));
      }
      // Bit numbers above: the ends of each field, or every bit.
      if (r.numbers !== 'none') {
        const ny = L.top + 10 * f;
        const shown = r.numbers === 'all' ? Array.from({ length: s.z - s.a + 1 }, (_, i) => s.a + i) : [...new Set([s.a, s.z])];
        for (const b of shown) kids.push(el('text', { className: ['rg-bitno'], x: n(PADX + (colOf(s.lane, b) + 0.5) * BW), y: n(ny) }, [txt(String(b))]));
      }
      // The value, one digit under each bit.
      if (fld.value !== null) {
        const vy = L.boxY + L.H + L.attrRows * ATTR_ROW + 12 * f;
        for (let b = s.a; b <= s.z; b++) {
          const digit = fld.value[fld.width - 1 - (b - fld.lo)]!;
          kids.push(el('text', { className: ['rg-value'], x: n(PADX + (colOf(s.lane, b) + 0.5) * BW), y: n(vy) }, [txt(digit)]));
        }
      }
    }

    // The name inside the widest part, and the notes below it.
    const L = lanes[h.lane]!;
    const H = L.H, hw = h.right - h.left, cx = (h.left + h.right) / 2, cy = L.boxY + H / 2;
    const across = hw - 6, along = H - 8;
    if (fld.name) {
      let shown: string | null = null, rotate = false;
      if (fld.name.length <= fit(across)) shown = fld.name;
      else if (fld.rotate === 'auto' && fld.name.length <= fit(along)) { shown = fld.name; rotate = true; }
      else {
        const turned = fld.rotate === 'auto' && fit(along) > fit(across);
        const room = fit(turned ? along : across);
        if (room >= 2) { shown = `${fld.name.slice(0, room - 1)}…`; rotate = turned; }
      }
      const cut = shown !== null && shown !== fld.name;
      if (shown === null || cut) notes.push(`The field name ${fld.name} is ${shown === null ? 'left out' : 'cut short'}: the field is too narrow for it. Widen it (style: { bit-width }) or shorten the name.`);
      if (shown !== null) {
        kids.push(el('text', {
          className: ['rg-name'], fontWeight: st.fontWeight, x: n(cx), y: n(cy), dy: '.35em',
          transform: rotate ? `rotate(-90 ${n(cx)} ${n(cy)})` : undefined,
        }, [...(cut ? [el('title', {}, [txt(fld.name)])] : []), txt(shown)]));
      }
    }
    fld.attr.forEach((line, k) => {
      const room = fit(hw + BW);
      const cut = line.length > room && room >= 2;
      if (cut) notes.push(`A note under ${fld.name || 'a reserved field'} ("${line}") is cut short: it is wider than the field. Shorten it.`);
      kids.push(el('text', { className: ['rg-attr'], x: n(cx), y: n(L.boxY + H + (k + 1) * ATTR_ROW - 2) }, [
        ...(cut ? [el('title', {}, [txt(line)])] : []),
        txt(cut ? `${line.slice(0, room - 1)}…` : line),
      ]));
    });
    body.push(el('g', paintProps(fld.paint, fld.reserved), kids));
  });

  if (r.footer) body.push(el('text', { className: ['rg-footer'], x: PADX, y: n(footerY) }, [txt(r.footer)]));

  const named = r.fields.filter(x => x.name).map(x => x.name);
  const summary = `Register diagram, ${r.bits} bits${named.length ? `: ${named.join(', ')}` : ''}.`;
  return el('svg', {
    className: ['rg'], style: `max-width:${n(width)}px`, fontSize: n(st.fontSize), fontFamily: st.font ?? undefined,
    viewBox: `0 0 ${n(width)} ${n(height)}`, width: n(width), height: n(height),
    role: 'img', ariaLabel: label.replace(/[<>]/g, ''), xmlns: 'http://www.w3.org/2000/svg',
  }, [el('desc', {}, [txt(summary)]), el('defs', {}, defs), ...body]);
}

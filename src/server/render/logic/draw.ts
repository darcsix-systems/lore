import dagre from '@dagrejs/dagre';
import type { Element } from 'hast';
import type { Logic, Paint, Part, Wire } from '../../../shared/logic/spec.ts';
import { CHAR, el, n, symbolOf, txt, type Symbol } from './symbols.ts';

type Pt = [number, number];
interface Placed { part: Part; sym: Symbol; x: number; y: number }       // x, y: the top left corner

const LEAD = 10;                                                         // how far a wire runs straight out of, and into, a pin

/**
 * Draws a logic diagram. Parts are placed by dagre in columns, left to right in the direction of the signals; each wire is then
 * routed by us, in right angles from the exact pin to the exact pin, because dagre knows boxes and not pins. The inputs of a gate
 * that came without pin names are put in the order that keeps its wires from crossing. `notes` collects what could not be
 * drawn as asked, for `lore check`.
 */
/** The gap between columns is where wires run side by side, so it grows with the number of wires to be fitted in. */
const gapFor = (g: Logic, wanted: number) => Math.max(wanted, Math.min(200, 36 + 9 * Math.ceil(new Set(g.wires.map(w => `${w.from.part}.${w.from.pin}`)).size / 2)));

export function drawLogic(g: Logic, label: string): Element {
  const st = g.style, f = st.fontSize / 12;
  const byId = new Map(g.parts.map(p => [p.id, p]));
  const syms = new Map<string, Symbol>();
  for (const p of g.parts) if (!p.container) syms.set(p.id, symbolOf(p, st.scale, f, st.fill !== 'none', st.lineWidth));

  // Columns and rows. Signals are read from the left, so a part belongs as far left as its inputs allow: with every wire reversed, dagre's
  // longest-path ranking puts the sources of the circuit furthest from its sinks, and the result is mirrored.
  const graph = new dagre.graphlib.Graph({ compound: true, multigraph: true });
  graph.setGraph({ rankdir: 'LR', ranker: 'longest-path', nodesep: st.nodeGap, ranksep: gapFor(g, st.rankGap), edgesep: 14, marginx: 0, marginy: 0 });
  graph.setDefaultEdgeLabel(() => ({}));
  for (const p of g.parts) { const s = syms.get(p.id); graph.setNode(p.id, s ? { width: s.w, height: s.h } : {}); }
  for (const p of g.parts) if (p.parent) graph.setParent(p.id, p.parent);
  g.wires.forEach((w, i) => { if (w.from.part !== w.to.part) graph.setEdge(w.to.part, w.from.part, {}, `w${i}`); });
  dagre.layout(graph);
  const flip = (x: number) => (graph.graph().width ?? 0) - x;

  const placed = new Map<string, Placed>();
  for (const p of g.parts) {
    const s = syms.get(p.id);
    if (!s) continue;
    const b = graph.node(p.id);
    placed.set(p.id, { part: p, sym: s, x: flip(b.x) - s.w / 2, y: b.y - s.h / 2 });
  }
  // The inputs of the design stand in a column at the left with their pins level, and the outputs, below, at the right.
  const inputs = [...placed.values()].filter(pl => pl.part.kind === 'input');
  if (inputs.length) {
    const edge = Math.max(...inputs.map(pl => pl.x + pl.sym.w));
    for (const i of inputs) i.x = edge - i.sym.w;
    // Each input stands level with what it feeds (the middle of its targets' pins), unless another is in the way: short wires, few jogs.
    const aimIn = (i: Placed) => {
      const ys = g.wires.filter(w => w.from.part === i.part.id).map(w => { const t = placed.get(w.to.part)!; const p = t.sym.pins.get(w.to.pin ?? '')?.y ?? t.sym.h / 2; return t.y + p; });
      return ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length - i.sym.pins.get('out')!.y : i.y;
    };
    let top = -Infinity;
    for (const i of [...inputs].sort((a, b) => aimIn(a) - aimIn(b))) { i.y = Math.max(aimIn(i), top); top = i.y + i.sym.h + st.nodeGap * 0.6; }
  }
  // The outputs of the design stand in a column of their own at the right, whatever their wires' lengths: that is how a schematic is read.
  const outputs = [...placed.values()].filter(pl => pl.part.kind === 'output');
  if (outputs.length) {
    const rest = [...placed.values()].filter(pl => pl.part.kind !== 'output');
    const edge = Math.max(...rest.map(pl => pl.x + pl.sym.w));
    for (const o of outputs) o.x = Math.max(o.x, edge + st.rankGap);
    const right = Math.max(...outputs.map(o => o.x));
    for (const o of outputs) o.x = right;
    // Each output stands level with the pin that drives it, unless another is in the way.
    const aim = (o: Placed) => {
      const w = g.wires.find(x => x.to.part === o.part.id);
      const src = w && placed.get(w.from.part);
      return src ? src.y + src.sym.pins.get(w!.from.pin)!.y - o.sym.pins.get('in')!.y : o.y;
    };
    let floor = -Infinity;
    for (const o of [...outputs].sort((a, b) => aim(a) - aim(b))) { o.y = Math.max(aim(o), floor); floor = o.y + o.sym.h + st.nodeGap * 0.6; }
  }
  const pinAt = (id: string, pin: string): { pt: Pt; side: 'left' | 'right' | 'top' | 'bottom' } => {
    const pl = placed.get(id)!, at = pl.sym.pins.get(pin)!;
    return { pt: [pl.x + at.x, pl.y + at.y], side: at.side };
  };

  // A gate's inputs are interchangeable: give them to its wires in the order of the wires' sources, top to bottom.
  const wires: Wire[] = g.wires.map(w => ({ ...w, to: { ...w.to } }));
  for (const p of g.parts) {
    if (!p.swappable) continue;
    const mine = wires.filter(w => w.to.part === p.id && w.to.pin !== null);
    const names = mine.map(w => w.to.pin!).sort((a, b) => p.pins.findIndex(x => x.name === a) - p.pins.findIndex(x => x.name === b));
    [...mine].sort((a, b) => pinAt(a.from.part, a.from.pin).pt[1] - pinAt(b.from.part, b.from.pin).pt[1]).forEach((w, i) => { w.to.pin = names[i]!; });
  }

  // Tracks: wires leave their source in the gap before the next column. A net (all wires from one output pin) shares one track.
  const nets = new Map<string, Wire[]>();
  for (const w of wires) { const k = `${w.from.part}.${w.from.pin}`; nets.set(k, [...(nets.get(k) ?? []), w]); }
  const trackOf = new Map<string, number>();
  const byGap = new Map<string, string[]>();
  for (const [k, ws] of nets) {
    const first = ws[0]!;
    const out = pinAt(first.from.part, first.from.pin).pt;
    byGap.set(`${Math.round(out[0])}`, [...(byGap.get(`${Math.round(out[0])}`) ?? []), k]);
  }
  for (const [gap, keys] of byGap) {
    // Nets whose vertical runs overlap need tracks of their own; those that do not may share one. First fit, by where the run starts.
    const span = (k: string): [number, number] => {
      const ys = [pinAt(nets.get(k)![0]!.from.part, nets.get(k)![0]!.from.pin).pt[1], ...nets.get(k)!.map(w => pinAt(w.to.part, w.to.pin!).pt[1])];
      return [Math.min(...ys), Math.max(...ys)];
    };
    const order = [...keys].sort((a, b) => span(a)[0] - span(b)[0] || span(a)[1] - span(b)[1]);
    const lanes: Array<Array<[number, number]>> = [];
    const laneOf = new Map<string, number>();
    for (const k of order) {
      const [lo, hi] = span(k);
      let i = lanes.findIndex(l => l.every(([a, b]) => hi < a - 4 || lo > b + 4));
      if (i < 0) { i = lanes.length; lanes.push([]); }
      lanes[i]!.push([lo, hi]); laneOf.set(k, i);
    }
    const x0 = Number(gap);
    for (const k of keys) trackOf.set(k, x0 + LEAD + ((gapFor(g, st.rankGap) - 2 * LEAD) * (laneOf.get(k)! + 1)) / (lanes.length + 1));
  }

  // Routes.
  const body: Element[] = [];
  const dots: Pt[] = [];
  const marks: Element[] = [];
  const texts: Element[] = [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = (x: number, y: number) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
  for (const pl of placed.values()) { grow(pl.x - 8, pl.y); grow(pl.x + pl.sym.w + 8, pl.y + pl.sym.h); }

  const tops = [...placed.values()].map(p => p.y), bottoms = [...placed.values()].map(p => p.y + p.sym.h);
  const ceiling = Math.min(...tops) - 16, floor = Math.max(...bottoms) + 16;
  let backCount = 0;
  const busMarked = new Set<string>();

  wires.forEach((w, wi) => {
    const a = pinAt(w.from.part, w.from.pin), b = pinAt(w.to.part, w.to.pin!);
    const start = a.pt, end = b.pt;
    const net = `${w.from.part}.${w.from.pin}`;
    const near: Pt = [start[0] + LEAD, start[1]];
    const approach: Pt = b.side === 'left' ? [end[0] - LEAD, end[1]] : b.side === 'bottom' ? [end[0], end[1] + LEAD] : b.side === 'top' ? [end[0], end[1] - LEAD] : [end[0] + LEAD, end[1]];
    const pts: Pt[] = [start, near];
    const interior = (graph.hasEdge(w.to.part, w.from.part, `w${wi}`) ? (graph.edge(w.to.part, w.from.part, `w${wi}`).points as Array<{ x: number; y: number }>) : []).slice(1, -1).map(q => ({ x: flip(q.x), y: q.y })).reverse();
    if (b.side === 'left' && approach[0] > near[0] + 4) {
      // Forward: along to the net's track, up or down, and on into the pin; through the dagre waypoints when columns are skipped.
      const tx = trackOf.get(net)!;
      // Level with the pin and nothing in the way: a straight line.
      const clear = Math.abs(start[1] - end[1]) < 1 && ![...placed.values()].some(q => q.part.id !== w.from.part && q.part.id !== w.to.part && q.y < start[1] + 4 && q.y + q.sym.h > start[1] - 4 && q.x < approach[0] && q.x + q.sym.w > near[0]);
      // The plain route (out, along to the track, across, in) is used unless a part is in its way; then dagre's waypoints, which were
      // made to carry a wire past the parts in the columns it skips, are followed.
      const plain: Pt[] = [start, near, [tx, start[1]], [tx, end[1]], approach, end];
      const hits = (a: Pt, b: Pt) => [...placed.values()].some(q => q.part.id !== w.from.part && q.part.id !== w.to.part
        && Math.max(a[0], b[0]) > q.x - 2 && Math.min(a[0], b[0]) < q.x + q.sym.w + 2 && Math.max(a[1], b[1]) > q.y - 2 && Math.min(a[1], b[1]) < q.y + q.sym.h + 2);
      const blocked = plain.some((p, k) => k > 0 && hits(plain[k - 1]!, p));
      const skipped = clear || !blocked ? [] : interior.filter(q => q.x > near[0] + 20 && q.x < approach[0] - 20);
      if (clear) { /* straight: nothing to add */ }
      else if (skipped.length === 0) { pts.push([tx, start[1]], [tx, end[1]]); }
      else {
        let prev: Pt = near;
        pts.push([tx, start[1]]);
        prev = [tx, start[1]];
        for (const q of skipped) { pts.push([prev[0], q.y], [q.x, q.y]); prev = [q.x, q.y]; }
        const mid = (prev[0] + approach[0]) / 2;
        pts.push([mid, prev[1]], [mid, end[1]]);
      }
    } else if (b.side === 'left') {
      // Feedback: round above all the parts, and down into the pin from its left.
      const up = ceiling - 6 * (backCount++ % 6);
      pts.push([near[0], up], [approach[0], up], [approach[0], end[1]]);
    } else {
      // A pin on the top or bottom: come level with it, then straight in.
      const tx = Math.max(near[0] + 2, trackOf.get(net) ?? near[0] + 2);
      const lane = b.side === 'bottom' ? Math.min(floor, Math.max(end[1] + LEAD, start[1])) + 0 : end[1] - LEAD;
      pts.push([tx, start[1]], [tx, lane], [end[0], lane]);
    }
    pts.push(approach, end);
    // Drop points that repeat or lie on a straight run.
    const clean: Pt[] = [];
    for (const p of pts) {
      const last = clean.at(-1);
      if (last && Math.abs(last[0] - p[0]) < 0.01 && Math.abs(last[1] - p[1]) < 0.01) continue;
      const prev = clean.at(-2);
      if (last && prev && ((Math.abs(prev[0] - last[0]) < 0.01 && Math.abs(last[0] - p[0]) < 0.01) || (Math.abs(prev[1] - last[1]) < 0.01 && Math.abs(last[1] - p[1]) < 0.01))) clean.pop();
      clean.push(p);
    }
    for (const [x, y] of clean) grow(x, y);
    const bus = w.width > 1;
    const d = clean.map(([x, y], i) => `${i ? 'L' : 'M'}${n(x)} ${n(y)}`).join('');
    body.push(el('g', { className: ['lg-net', ...(w.paint && 'palette' in w.paint ? [`tm-c${w.paint.palette}`] : [])], style: w.paint && 'hex' in w.paint ? `color:${w.paint.hex}` : undefined }, [
      el('path', { className: ['lg-wire', ...(bus ? ['lg-bus'] : [])], strokeWidth: n(st.wireWidth * (bus ? 2 : 1)), d }),
    ]));
    // The first vertical run of a net with several wires is where it branches: a dot there.
    if (nets.get(net)!.length > 1 && clean[1] && clean[2] && Math.abs(clean[2][0] - clean[1][0]) < 0.01 && clean.length > 2) dots.push([clean[1][0], clean[1][1]]);
    if (bus && !busMarked.has(net)) {
      busMarked.add(net);
      const mx = start[0] + LEAD * 0.5, my = start[1];
      marks.push(el('path', { className: ['lg-slash'], strokeWidth: n(st.wireWidth), d: `M${n(mx - 3)} ${n(my + 5)}L${n(mx + 3)} ${n(my - 5)}` }));
      texts.push(el('text', { className: ['lg-width'], x: n(mx + 3), y: n(my - 8), fontSize: n(9 * f) }, [txt(String(w.width))]));
    }
    if (w.label) {
      // On the longest straight run along the wire, above it.
      let best: { x: number; y: number; len: number } | null = null;
      for (let i = 1; i < clean.length; i++) {
        const [x1, y1] = clean[i - 1]!, [x2, y2] = clean[i]!;
        if (Math.abs(y1 - y2) < 0.01 && Math.abs(x2 - x1) > (best?.len ?? 0)) best = { x: (x1 + x2) / 2, y: y1, len: Math.abs(x2 - x1) };
      }
      if (best) {
        texts.push(el('text', { className: ['lg-label'], x: n(best.x), y: n(best.y - 4 * f), fontSize: n(10 * f) }, [txt(w.label)]));
        const half = (w.label.length * CHAR * 10 * f) / 2;
        grow(best.x - half, best.y - 14 * f); grow(best.x + half, best.y);
      }
    }
  });

  // Frames round the parts of a module.
  const frames: Element[] = [];
  const PAD = 18 * f, TOP = 26 * f;
  const boxOf = (id: string): { x0: number; y0: number; x1: number; y1: number } | null => {
    const part = byId.get(id)!;
    if (!part.container) { const pl = placed.get(id)!; return { x0: pl.x, y0: pl.y, x1: pl.x + pl.sym.w, y1: pl.y + pl.sym.h }; }
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const k of g.parts) {
      if (k.parent !== id) continue;
      const b = boxOf(k.id);
      if (!b) continue;
      x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0); x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1);
    }
    return Number.isFinite(x0) ? { x0: x0 - PAD, y0: y0 - TOP, x1: x1 + PAD, y1: y1 + PAD } : null;
  };
  const depth = (p: Part): number => (p.parent ? 1 + depth(byId.get(p.parent)!) : 0);
  for (const p of g.parts.filter(x => x.container).sort((a, b) => depth(a) - depth(b))) {
    const b = boxOf(p.id);
    if (!b) continue;
    grow(b.x0, b.y0); grow(b.x1, b.y1);
    frames.push(el('g', { className: ['lg-frame', ...(p.paint && 'palette' in p.paint ? [`tm-c${p.paint.palette}`] : [])], style: p.paint && 'hex' in p.paint ? `color:${p.paint.hex}` : undefined }, [
      el('rect', { className: ['lg-frame-box'], strokeWidth: n(st.lineWidth * 0.9), x: n(b.x0), y: n(b.y0), width: n(b.x1 - b.x0), height: n(b.y1 - b.y0), rx: n(8 * f) }),
      el('text', { className: ['lg-frame-name'], fontWeight: st.fontWeight, x: n(b.x0 + 10 * f), y: n(b.y0 + 16 * f) }, [txt(p.name || p.id)]),
    ]));
  }

  const M = 14, titleH = g.title ? 28 * f : 0;
  const ox = M - minX, oy = M + titleH - minY;
  const width = maxX - minX + 2 * M, height = maxY - minY + 2 * M + titleH;
  const paintProps = (p: Paint | null, base: string[]) => ({ className: [...base, ...(p && 'palette' in p ? [`tm-c${p.palette}`] : [])], style: p && 'hex' in p ? `color:${p.hex}` : undefined });

  const parts = [...placed.values()].map(pl => el('g', { ...paintProps(pl.part.paint, ['lg-part']), transform: `translate(${n(pl.x)} ${n(pl.y)})` }, [
    el('title', {}, [txt(`${pl.part.name || pl.part.id} (${pl.part.kind})`)]),
    ...pl.sym.shapes,
    ...(pl.part.kind !== 'block' && ['and', 'or', 'nand', 'nor', 'xor', 'xnor', 'not', 'buf', 'mux', 'demux', 'alu'].includes(pl.part.kind) && pl.part.name
      ? [el('text', { className: ['lg-name'], fontWeight: st.fontWeight, x: n(pl.sym.w / 2), y: n(pl.sym.h + 12 * f), fontSize: n(11 * f) }, [txt(pl.part.name)])] : []),
    ...pl.part.notes.filter(() => !['dff', 'latch', 'ram', 'rom', 'fifo', 'block'].includes(pl.part.kind)).map((t, i) => el('text', { className: ['lg-note'], x: n(pl.sym.w / 2), y: n(pl.sym.h + (pl.part.name ? 24 : 12) * f + i * 11 * f), fontSize: n(10 * f) }, [txt(t)])),
  ]));
  for (const pl of placed.values()) if (pl.part.name && ['and', 'or', 'nand', 'nor', 'xor', 'xnor', 'not', 'buf', 'mux', 'demux', 'alu'].includes(pl.part.kind)) grow(pl.x, pl.y + pl.sym.h + 16 * f);

  const named = g.parts.filter(p => !p.container).map(p => p.name || p.id);
  return el('svg', {
    className: ['lg'], style: `max-width:${n(width)}px`, fontSize: n(st.fontSize), fontFamily: st.font ?? undefined,
    viewBox: `0 0 ${n(width)} ${n(height)}`, width: n(width), height: n(height),
    role: 'img', ariaLabel: label.replace(/[<>]/g, ''), xmlns: 'http://www.w3.org/2000/svg',
  }, [
    el('desc', {}, [txt(`Logic diagram, ${named.length} part${named.length === 1 ? '' : 's'}: ${named.join(', ')}.`)]),
    ...(g.title ? [el('text', { className: ['lg-title-text'], x: M, y: n(M + 18 * f) }, [txt(g.title)])] : []),
    el('g', { transform: `translate(${n(ox)} ${n(oy)})` }, [
      ...frames, ...body, ...dots.map(([x, y]) => el('circle', { className: ['lg-dot'], cx: n(x), cy: n(y), r: n(2.6 + st.wireWidth) })),
      ...marks, ...parts, ...texts,
    ]),
  ]);
}

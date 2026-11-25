import dagre from '@dagrejs/dagre';
import type { Element, ElementContent } from 'hast';
import type { Edge, Graph, Node, Paint } from '../../../shared/graph/spec.ts';

type Prop = string | number | boolean | string[] | undefined;

/** The drawing is built as a syntax tree, never as a string, so nothing a document says can become markup. */
const el = (tagName: string, properties: Record<string, Prop> = {}, children: ElementContent[] = []): Element => {
  const clean: Element['properties'] = {};
  for (const [k, v] of Object.entries(properties)) if (v !== undefined) clean[k] = v;
  return { type: 'element', tagName, properties: clean, children };
};
const txt = (value: string): ElementContent => ({ type: 'text', value });
const n = (v: number) => Math.round(v * 100) / 100;
const CHAR = 0.6;                                    // the width of a character, in font sizes

interface Box { x: number; y: number; w: number; h: number }   // centre and size
interface Placed { node: Node; box: Box }

const RANKDIR = { right: 'LR', left: 'RL', down: 'TB', up: 'BT' } as const;

/** A path in right angles through `pts`, each corner rounded by `r` (less where the runs on either side are short). */
function rounded(pts: Array<[number, number]>, r: number): string {
  if (pts.length < 2) return '';
  let d = `M${n(pts[0]![0])} ${n(pts[0]![1])}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1]!, c = pts[i]!, b = pts[i + 1]!;
    const la = Math.hypot(c[0] - a[0], c[1] - a[1]), lb = Math.hypot(b[0] - c[0], b[1] - c[1]);
    const k = Math.min(r, la / 2, lb / 2);
    d += `L${n(c[0] - ((c[0] - a[0]) / la) * k)} ${n(c[1] - ((c[1] - a[1]) / la) * k)}Q${n(c[0])} ${n(c[1])} ${n(c[0] + ((b[0] - c[0]) / lb) * k)} ${n(c[1] + ((b[1] - c[1]) / lb) * k)}`;
  }
  return `${d}L${n(pts.at(-1)![0])} ${n(pts.at(-1)![1])}`;
}

/** Joins points with right angles: straight where they are level, otherwise along, across and along again, halfway between. */
function orthogonal(chain: Array<[number, number]>, horizontal: boolean): Array<[number, number]> {
  const a = horizontal ? 0 : 1, c = 1 - a;                       // the axis the arrows run along, and the one across it
  const at = (along: number, cross: number): [number, number] => (horizontal ? [along, cross] : [cross, along]);
  const out: Array<[number, number]> = [chain[0]!];
  for (const q of chain.slice(1)) {
    const last = out.at(-1)!;
    if (Math.abs(last[c] - q[c]) > 0.5 && Math.abs(last[a] - q[a]) > 0.5) {
      const mid = (last[a] + q[a]) / 2;
      out.push(at(mid, last[c]), at(mid, q[c]));
    }
    out.push(q);
  }
  // Drop repeated points and points on a straight run.
  const clean: Array<[number, number]> = [];
  for (const p of out) {
    const l = clean.at(-1);
    if (l && Math.abs(l[0] - p[0]) < 0.01 && Math.abs(l[1] - p[1]) < 0.01) continue;
    const pr = clean.at(-2);
    if (l && pr && ((Math.abs(pr[0] - l[0]) < 0.01 && Math.abs(l[0] - p[0]) < 0.01) || (Math.abs(pr[1] - l[1]) < 0.01 && Math.abs(l[1] - p[1]) < 0.01))) clean.pop();
    clean.push(p);
  }
  return clean;
}

/** The triangle at the end of an arrow, with its tip at `tip`, pointing along `dir`. */
function head(tip: [number, number], dir: [number, number], len: number, half: number): string {
  const l = Math.hypot(dir[0], dir[1]) || 1, ux = dir[0] / l, uy = dir[1] / l;
  const bx = tip[0] - ux * len, by = tip[1] - uy * len;
  return `M${n(tip[0])} ${n(tip[1])}L${n(bx - uy * half)} ${n(by + ux * half)}L${n(bx + uy * half)} ${n(by - ux * half)}Z`;
}

/**
 * Draws a block diagram or a state machine. The boxes are placed by dagre (layers, in the direction of the arrows); frames are drawn
 * round the boxes they contain. It has no ids of its own, so two on a page cannot meet.
 */
export function drawGraph(g: Graph, label: string): Element {
  const st = g.style, f = st.fontSize / 12;
  const PADX = 14 * f, PADY = 10 * f, NAME = 14 * f, NOTE = 13 * f, LABEL_SIZE = 11 * f;
  const byId = new Map(g.nodes.map(x => [x.id, x]));
  const isBlock = g.flavour === 'block';

  const sizeOf = (x: Node): { w: number; h: number } => {
    if (x.shape === 'initial') return { w: 14 * f, h: 14 * f };
    if (x.shape === 'final') return { w: 20 * f, h: 20 * f };
    const widest = Math.max(x.name.length * CHAR * 12 * f + (st.fontWeight >= 600 ? 4 : 0), ...x.notes.map(t => t.length * CHAR * 11 * f * 0.95));
    return { w: Math.max(isBlock ? 96 * f : 84 * f, widest + PADX * 2), h: PADY * 2 + NAME + x.notes.length * NOTE };
  };

  // An arrow from a box to itself is drawn as a loop that dagre knows nothing about, so its room is added to the box: on the right for
  // arrows that run down or up, above for arrows that run right or left. The box is drawn at its own place inside the larger one.
  const sideways = g.direction === 'down' || g.direction === 'up';
  const loopLabel = (e: Edge) => (e.label ? e.label.length * CHAR * LABEL_SIZE + 10 : 0);
  const loops = new Map<string, Edge[]>();
  for (const e of g.edges) if (e.from === e.to) loops.set(e.from, [...(loops.get(e.from) ?? []), e]);
  const extra = (x: Node): { w: number; h: number } => {
    const own = loops.get(x.id);
    if (!own) return { w: 0, h: 0 };
    return sideways ? { w: 34 * f + Math.max(...own.map(loopLabel)), h: 0 } : { w: 0, h: 34 * f + (own.some(e => e.label) ? LABEL_SIZE + 4 : 0) };
  };

  const graph = new dagre.graphlib.Graph({ compound: true, multigraph: true });
  graph.setGraph({ rankdir: RANKDIR[g.direction], nodesep: st.nodeGap, ranksep: st.rankGap, edgesep: 24, marginx: 0, marginy: 0 });
  graph.setDefaultEdgeLabel(() => ({}));
  // dagre puts boxes that tie in the order it saw them back to front, so they are given to it back to front: the first written comes out first.
  for (const x of [...g.nodes].reverse()) { const s = sizeOf(x), more = extra(x); graph.setNode(x.id, x.container ? {} : { width: s.w + more.w, height: s.h + more.h }); }
  for (const x of g.nodes) if (x.parent) graph.setParent(x.id, x.parent);
  [...g.edges.entries()].reverse().forEach(([i, e]) => {
    if (e.from === e.to) return;
    const lw = e.label ? e.label.length * CHAR * LABEL_SIZE + 10 : 0;
    graph.setEdge(e.from, e.to, e.label ? { width: lw, height: LABEL_SIZE + 6, labelpos: 'c' } : {}, `e${i}`);
  });
  dagre.layout(graph);

  // Where each box is, and a frame for each container: the box that holds its children, with room for its name.
  const placed = new Map<string, Placed>();
  for (const x of g.nodes) {
    if (x.container) continue;
    const b = graph.node(x.id), more = extra(x), s = sizeOf(x);
    // The box sits at the left (or the bottom) of the room that was made for it.
    placed.set(x.id, { node: x, box: { x: b.x - more.w / 2, y: b.y + more.h / 2, w: s.w, h: s.h } });
  }
  const FRAME_PAD = 14 * f, FRAME_TOP = 26 * f;
  const frames = new Map<string, Box>();
  const frameOf = (c: Node): Box | null => {
    if (frames.has(c.id)) return frames.get(c.id)!;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const k of g.nodes) {
      if (k.parent !== c.id) continue;
      const b = k.container ? frameOf(k) : placed.get(k.id)?.box;
      if (!b) continue;
      x0 = Math.min(x0, b.x - b.w / 2); x1 = Math.max(x1, b.x + b.w / 2); y0 = Math.min(y0, b.y - b.h / 2); y1 = Math.max(y1, b.y + b.h / 2);
    }
    if (!Number.isFinite(x0)) return null;
    // A frame must be wide enough for its own name.
    const need = c.name.length * CHAR * 12 * f + 2 * FRAME_PAD;
    const w = Math.max(x1 - x0 + 2 * FRAME_PAD, need), cx = (x0 + x1) / 2;
    const box: Box = { x: cx, y: (y0 - FRAME_TOP + y1 + FRAME_PAD) / 2, w, h: y1 - y0 + FRAME_TOP + FRAME_PAD };
    frames.set(c.id, box);
    return box;
  };
  for (const c of g.nodes) if (c.container) frameOf(c);

  // The extent of everything, to make a canvas.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const grow = (x: number, y: number) => { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); };
  for (const { box } of placed.values()) { grow(box.x - box.w / 2, box.y - box.h / 2); grow(box.x + box.w / 2, box.y + box.h / 2); }
  for (const b of frames.values()) { grow(b.x - b.w / 2, b.y - b.h / 2); grow(b.x + b.w / 2, b.y + b.h / 2); }
  // An arrow that runs back against the others (the way out of a cycle) is taken round the outside, past the boxes in between, instead of
  // through the middle of the diagram: out of the side of its source, along the edge of the diagram, and into the side of its target.
  const lateral = g.direction === 'right' || g.direction === 'left';
  const alongOf = (b: Box) => (lateral ? b.x : b.y), crossOf = (b: Box) => (lateral ? b.y : b.x);
  const forward = g.direction === 'right' || g.direction === 'down' ? 1 : -1;
  const roundTrip = new Map<number, { path: Array<[number, number]> }>();
  {
    interface Back { i: number; lo: number; hi: number; side: -1 | 1 }
    const backs: Back[] = [];
    const centre = (() => { const all = [...placed.values()].map(p => crossOf(p.box)); return (Math.min(...all) + Math.max(...all)) / 2; })();
    g.edges.forEach((e, i) => {
      if (e.from === e.to) return;
      const s = placed.get(e.from)!.box, d = placed.get(e.to)!.box;
      if (forward * (alongOf(d) - alongOf(s)) >= -1) return;
      backs.push({ i, lo: Math.min(alongOf(s), alongOf(d)), hi: Math.max(alongOf(s), alongOf(d)), side: (crossOf(s) + crossOf(d)) / 2 < centre ? -1 : 1 });
    });
    for (const side of [-1, 1] as const) {
      const mine = backs.filter(b => b.side === side).sort((x, y) => (x.hi - x.lo) - (y.hi - y.lo));
      const lanes: Array<Array<[number, number]>> = [];
      for (const b of mine) {
        let k = lanes.findIndex(l => l.every(([lo, hi]) => b.hi < lo - 2 || b.lo > hi + 2));
        if (k < 0) { k = lanes.length; lanes.push([]); }
        lanes[k]!.push([b.lo, b.hi]);
        const e = g.edges[b.i]!, s = placed.get(e.from)!.box, d = placed.get(e.to)!.box;
        // How far out the boxes in between reach on this side, and then a lane for each arrow that goes that way.
        const between = [...placed.values()].filter(p => alongOf(p.box) >= b.lo - 1 && alongOf(p.box) <= b.hi + 1);
        // A box with a loop of its own reaches further on the side the loop is drawn.
        const loopRoom = (p: { node: Node }) => (sideways ? extra(p.node).w : extra(p.node).h);
        const reach = side === 1
          ? Math.max(...between.map(p => crossOf(p.box) + (lateral ? p.box.h : p.box.w) / 2 + (sideways ? loopRoom(p) : 0)))
          : Math.min(...between.map(p => crossOf(p.box) - (lateral ? p.box.h : p.box.w) / 2 - (sideways ? 0 : loopRoom(p))));
        const out = reach + side * (16 * f + k * 14 * f);
        const sSide = (lateral ? s.h : s.w) / 2, dSide = (lateral ? d.h : d.w) / 2;
        const at = (a: number, c: number): [number, number] => (lateral ? [a, c] : [c, a]);
        roundTrip.set(b.i, { path: [at(alongOf(s), crossOf(s) + side * sSide), at(alongOf(s), out), at(alongOf(d), out), at(alongOf(d), crossOf(d) + side * dSide)] });
      }
    }
  }
  const labels: Array<{ e: Edge; x: number; y: number; w: number }> = [];
  const paths: Array<{ e: Edge; pts: Array<[number, number]>; loop?: boolean }> = [];
  g.edges.forEach((e, i) => {
    if (e.from === e.to) {
      const at = placed.get(e.from)!.box;
      const k = (loops.get(e.from) ?? []).indexOf(e), reach = (26 + k * 14) * f;
      const pts: Array<[number, number]> = sideways
        ? [[at.x + at.w / 2, at.y - at.h * 0.22], [at.x + at.w / 2 + reach, at.y - at.h * 0.5], [at.x + at.w / 2 + reach, at.y + at.h * 0.5], [at.x + at.w / 2, at.y + at.h * 0.22]]
        : [[at.x - at.w * 0.22, at.y - at.h / 2], [at.x - at.w * 0.42, at.y - at.h / 2 - reach], [at.x + at.w * 0.42, at.y - at.h / 2 - reach], [at.x + at.w * 0.22, at.y - at.h / 2]];
      paths.push({ e, pts, loop: true });
      for (const [x, y] of pts) grow(x, y);
      if (e.label) {
        const w = e.label.length * CHAR * LABEL_SIZE;
        const lx = sideways ? at.x + at.w / 2 + reach + 6 * f + w / 2 : at.x, ly = sideways ? at.y : at.y - at.h / 2 - reach - 8 * f;
        labels.push({ e, x: lx, y: ly, w }); grow(lx - w / 2, ly - LABEL_SIZE); grow(lx + w / 2, ly + LABEL_SIZE);
      }
      return;
    }
    // dagre gives a curve from box to box; the arrow is drawn in right angles instead, from the middle of the side that faces where it
    // is going, through dagre's waypoints (which carry a long arrow past the boxes in between) to the middle of the side it arrives at.
    const d = graph.edge(e.from, e.to, `e${i}`);
    const horizontal = g.direction === 'right' || g.direction === 'left';
    const ax = horizontal ? 0 : 1;
    const src = placed.get(e.from)!.box, dst = placed.get(e.to)!.box;
    const way = (d.points as Array<{ x: number; y: number }>).slice(1, -1).map(p => [p.x, p.y] as [number, number]);
    const side = (b: Box, toward: [number, number]): [number, number] => {
      const sign = Math.sign(toward[ax] - (horizontal ? b.x : b.y)) || 1;
      return horizontal ? [b.x + (sign * b.w) / 2, b.y] : [b.x, b.y + (sign * b.h) / 2];
    };
    // The plain route, one elbow from side to side, is used unless a box is in its way; then dagre's waypoints are followed.
    const plain = orthogonal([side(src, [dst.x, dst.y]), side(dst, [src.x, src.y])], horizontal);
    const hits = (a: [number, number], b: [number, number]) => [...placed.values()].some(q => q.node.id !== e.from && q.node.id !== e.to
      && Math.max(a[0], b[0]) > q.box.x - q.box.w / 2 - 3 && Math.min(a[0], b[0]) < q.box.x + q.box.w / 2 + 3 && Math.max(a[1], b[1]) > q.box.y - q.box.h / 2 - 3 && Math.min(a[1], b[1]) < q.box.y + q.box.h / 2 + 3);
    const clear = !plain.some((p, k) => k > 0 && hits(plain[k - 1]!, p));
    const back = roundTrip.get(i);
    const pts = back ? back.path : clear || way.length === 0 ? plain : orthogonal([side(src, way[0]!), ...way, side(dst, way.at(-1)!)], horizontal);
    paths.push({ e, pts });
    for (const [x, y] of pts) grow(x, y);
    if (e.label) {
      // On the longest straight run: above it when it runs along the arrows, beside it when it runs across them.
      const w = e.label.length * CHAR * LABEL_SIZE;
      let best = { x: pts[0]![0], y: pts[0]![1], len: -1, flat: true };
      for (let k = 1; k < pts.length; k++) {
        const [x1, y1] = pts[k - 1]!, [x2, y2] = pts[k]!;
        const len = Math.hypot(x2 - x1, y2 - y1);
        if (len > best.len) best = { x: (x1 + x2) / 2, y: (y1 + y2) / 2, len, flat: Math.abs(y1 - y2) < 0.01 };
      }
      const lx = best.flat ? best.x : best.x + 6 * f + w / 2, ly = best.flat ? best.y - 8 * f : best.y;
      labels.push({ e, x: lx, y: ly, w });
      grow(lx - w / 2, ly - LABEL_SIZE); grow(lx + w / 2, ly + LABEL_SIZE);
    }
  });
  // Arrows between the same two columns would all turn at the same place and lie on top of one another there. Arrows that leave one box (or
  // arrive at one) are one bus: a single trunk, one common crossbar, and a drop to each box, as in an organisation chart. Different buses
  // between the same columns get tracks of their own, so they do not cross.
  {
    const a = g.direction === 'right' || g.direction === 'left' ? 0 : 1, c = 1 - a;
    interface Run { path: number; at: number; lo: number; hi: number; along: number; from: string; to: string }
    const runs: Run[] = [];
    paths.forEach(({ pts, loop, e }, pi) => {
      if (loop || roundTrip.has(g.edges.indexOf(e))) return;
      for (let k = 1; k < pts.length - 2; k++) {        // across-runs that are not the first or last piece of the arrow
        const p = pts[k]!, q = pts[k + 1]!;
        if (Math.abs(p[a] - q[a]) < 0.01 && Math.abs(p[c] - q[c]) > 0.5) runs.push({ path: pi, at: k, lo: Math.min(p[c], q[c]), hi: Math.max(p[c], q[c]), along: p[a], from: e.from, to: e.to });
      }
    });
    // Runs in the same gap (the same place along the arrows) that share a source or a target belong to one bus.
    const gaps = new Map<number, Run[]>();
    for (const r of runs) { const key = Math.round(r.along / 6); gaps.set(key, [...(gaps.get(key) ?? []), r]); }
    for (const list of gaps.values()) {
      const parent = list.map((_, i) => i);
      const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
      list.forEach((r, i) => list.forEach((q, k) => { if (k > i && (r.from === q.from || r.to === q.to)) parent[find(k)] = find(i); }));
      const buses = new Map<number, Run[]>();
      list.forEach((r, i) => buses.set(find(i), [...(buses.get(find(i)) ?? []), r]));
      const all = [...buses.values()].map(rs => ({ rs, lo: Math.min(...rs.map(r => r.lo)), hi: Math.max(...rs.map(r => r.hi)), along: rs.reduce((t, r) => t + r.along, 0) / rs.length }));
      const lanes: Array<Array<[number, number]>> = [];
      const laneOf = new Map<(typeof all)[number], number>();
      for (const b of [...all].sort((x, y) => x.lo - y.lo)) {
        let i = lanes.findIndex(l => l.every(([lo, hi]) => b.hi < lo - 2 || b.lo > hi + 2));
        if (i < 0) { i = lanes.length; lanes.push([]); }
        lanes[i]!.push([b.lo, b.hi]); laneOf.set(b, i);
      }
      const pitch = Math.min(12 * f, (st.rankGap * 0.7) / Math.max(1, lanes.length));
      for (const b of all) {
        const along = b.along + (laneOf.get(b)! - (lanes.length - 1) / 2) * pitch;
        for (const r of b.rs) { const pts = paths[r.path]!.pts; pts[r.at]![a] = along; pts[r.at + 1]![a] = along; }
      }
    }
    for (const { pts, loop } of paths) if (!loop) for (const [x, y] of pts) grow(x, y);
  }
  const M = 12;
  const titleH = g.title ? 28 * f : 0;
  const ox = M - minX, oy = M + titleH - minY;
  const width = maxX - minX + 2 * M, height = maxY - minY + 2 * M + titleH;
  const X = (v: number) => n(v + ox), Y = (v: number) => n(v + oy);

  const paintProps = (p: Paint | null, base: string[]): Record<string, Prop> => ({
    className: [...base, ...(p && 'palette' in p ? [`tm-c${p.palette}`] : [])],
    style: p && 'hex' in p ? `color:${p.hex}` : undefined,
  });

  const body: Element[] = [];
  if (g.title) body.push(el('text', { className: ['gr-title'], x: M, y: n(M + 18 * f) }, [txt(g.title)]));

  // Frames, outermost first so an inner one is drawn over it.
  const depth = (x: Node): number => (x.parent ? 1 + depth(byId.get(x.parent)!) : 0);
  for (const c of g.nodes.filter(x => x.container && frames.has(x.id)).sort((a, b) => depth(a) - depth(b))) {
    const b = frames.get(c.id)!;
    body.push(el('g', paintProps(c.paint, ['gr-frame']), [
      el('title', {}, [txt(c.name)]),
      ...(c.paint !== null && st.fill !== 'none' ? [el('rect', { className: ['gr-tint'], x: X(b.x - b.w / 2), y: Y(b.y - b.h / 2), width: n(b.w), height: n(b.h), rx: 8 * f })] : []),
      el('rect', { className: ['gr-frame-box'], strokeWidth: n(st.lineWidth * 0.9), x: X(b.x - b.w / 2), y: Y(b.y - b.h / 2), width: n(b.w), height: n(b.h), rx: 8 * f }),
      el('text', { className: ['gr-frame-name'], fontWeight: st.fontWeight, x: X(b.x - b.w / 2 + 10 * f), y: Y(b.y - b.h / 2 + 16 * f) }, [txt(c.name)]),
    ]));
  }

  // Arrows. The line stops where the arrowhead begins, and each head is a shape of its own, so no reader needs marker support.
  const HEAD = 8 + st.arrowWidth * 1.5, HALF = 3.6 + st.arrowWidth * 0.8;
  for (const { e, pts, loop } of paths) {
    if (pts.length < 2) continue;
    const line = pts.map(([x, y]) => [x + ox, y + oy] as [number, number]);
    const heads: string[] = [];
    const last = line.length - 1;
    const arrowEnd = e.kind !== '-';
    const arrowStart = e.kind === '<->';
    const tailDir = (a: [number, number], b: [number, number]): [number, number] => [b[0] - a[0], b[1] - a[1]];
    if (arrowEnd) {
      let k = last - 1; while (k > 0 && Math.hypot(...tailDir(line[k]!, line[last]!)) < 1) k--;
      const dir = tailDir(line[k]!, line[last]!);
      heads.push(head(line[last]!, dir, HEAD, HALF));
      const l = Math.hypot(...dir) || 1;
      line[last] = [line[last]![0] - (dir[0] / l) * (HEAD - 1), line[last]![1] - (dir[1] / l) * (HEAD - 1)];
    }
    if (arrowStart) {
      let k = 1; while (k < last && Math.hypot(...tailDir(line[k]!, line[0]!)) < 1) k++;
      const dir = tailDir(line[k]!, line[0]!);
      heads.push(head(line[0]!, dir, HEAD, HALF));
      const l = Math.hypot(...dir) || 1;
      line[0] = [line[0]![0] - (dir[0] / l) * (HEAD - 1), line[0]![1] - (dir[1] / l) * (HEAD - 1)];
    }
    body.push(el('g', paintProps(e.paint, ['gr-edge']), [
      el('path', { className: ['gr-line', ...(e.kind === '..>' ? ['gr-dashed'] : [])], strokeWidth: st.arrowWidth, d: loop ? `M${n(line[0]![0])} ${n(line[0]![1])}C${line.slice(1).map(([x, y]) => `${n(x)} ${n(y)}`).join(' ')}` : rounded(line, 9 * f) }),
      ...heads.map(d => el('path', { className: ['gr-head'], d })),
    ]));
  }
  for (const l of labels) body.push(el('text', { className: ['gr-edge-label'], x: X(l.x), y: Y(l.y), dy: '.35em' }, [txt(l.e.label)]));

  // Boxes, and the dots of a state machine.
  for (const { node: x, box: b } of placed.values()) {
    const kids: Element[] = [];
    if (x.shape === 'initial') {
      kids.push(el('circle', { className: ['gr-dot'], cx: X(b.x), cy: Y(b.y), r: n(b.w / 2) }));
    } else if (x.shape === 'final') {
      kids.push(el('circle', { className: ['gr-ring'], strokeWidth: st.lineWidth, cx: X(b.x), cy: Y(b.y), r: n(b.w / 2 - 1) }));
      kids.push(el('circle', { className: ['gr-dot'], cx: X(b.x), cy: Y(b.y), r: n(b.w / 2 - 5 * f) }));
    } else {
      const rx = isBlock ? 4 * f : 12 * f;
      const rect = { x: X(b.x - b.w / 2), y: Y(b.y - b.h / 2), width: n(b.w), height: n(b.h), rx: n(rx) };
      kids.push(el('title', {}, [txt([x.name, ...x.notes].join(' — '))]));
      if (x.paint !== null && st.fill !== 'none') kids.push(el('rect', { className: [st.fill === 'solid' ? 'gr-solid' : 'gr-tint'], ...rect }));
      kids.push(el('rect', { className: ['gr-box'], strokeWidth: st.lineWidth, ...rect }));
      const top = b.y - b.h / 2 + PADY;
      kids.push(el('text', { className: ['gr-name'], fontWeight: st.fontWeight, x: X(b.x), y: Y(top + NAME / 2), dy: '.35em' }, [txt(x.name)]));
      x.notes.forEach((t, k) => kids.push(el('text', { className: ['gr-note'], x: X(b.x), y: Y(top + NAME + k * NOTE + NOTE / 2), dy: '.35em' }, [txt(t)])));
    }
    body.push(el('g', paintProps(x.paint, ['gr-node', ...(x.shape !== 'box' ? ['gr-mark'] : [])]), kids));
  }

  const named = g.nodes.filter(x => x.shape === 'box' && !x.container).map(x => x.name);
  const summary = `${isBlock ? 'Block diagram' : 'State machine'}, ${named.length} ${isBlock ? 'block' : 'state'}${named.length === 1 ? '' : 's'}: ${named.join(', ')}.`;
  return el('svg', {
    className: ['gr'], style: `max-width:${n(width)}px`, fontSize: n(st.fontSize), fontFamily: st.font ?? undefined,
    viewBox: `0 0 ${n(width)} ${n(height)}`, width: n(width), height: n(height),
    role: 'img', ariaLabel: label.replace(/[<>]/g, ''), xmlns: 'http://www.w3.org/2000/svg',
  }, [el('desc', {}, [txt(summary)]), ...body]);
}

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

/** A smooth path through points: Catmull-Rom turned into cubic curves, so a straight run stays straight. */
function smooth(pts: Array<[number, number]>): string {
  if (pts.length < 2) return '';
  let d = `M${n(pts[0]![0])} ${n(pts[0]![1])}`;
  if (pts.length === 2) return `${d}L${n(pts[1]![0])} ${n(pts[1]![1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i]!, p1 = pts[i]!, p2 = pts[i + 1]!, p3 = pts[i + 2] ?? p2;
    const c1: [number, number] = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2: [number, number] = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${n(c1[0])} ${n(c1[1])} ${n(c2[0])} ${n(c2[1])} ${n(p2[0])} ${n(p2[1])}`;
  }
  return d;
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
  for (const x of g.nodes) { const s = sizeOf(x), more = extra(x); graph.setNode(x.id, x.container ? {} : { width: s.w + more.w, height: s.h + more.h }); }
  for (const x of g.nodes) if (x.parent) graph.setParent(x.id, x.parent);
  g.edges.forEach((e, i) => {
    if (e.from === e.to) return;
    const lw = e.label ? e.label.length * CHAR * LABEL_SIZE + 10 : 0;
    graph.setEdge(e.from, e.to, e.label ? { width: lw, height: LABEL_SIZE + 6, labelpos: 'r', labeloffset: 6 } : {}, `e${i}`);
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
    const d = graph.edge(e.from, e.to, `e${i}`);
    const pts = (d.points as Array<{ x: number; y: number }>).map(p => [p.x, p.y] as [number, number]);
    paths.push({ e, pts });
    for (const [x, y] of pts) grow(x, y);
    if (e.label && d.x !== undefined && d.y !== undefined) {
      const w = e.label.length * CHAR * LABEL_SIZE;
      labels.push({ e, x: d.x, y: d.y, w });
      grow(d.x - w / 2, d.y - LABEL_SIZE); grow(d.x + w / 2, d.y + LABEL_SIZE);
    }
  });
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
      el('path', { className: ['gr-line', ...(e.kind === '..>' ? ['gr-dashed'] : [])], strokeWidth: st.arrowWidth, d: loop ? `M${n(line[0]![0])} ${n(line[0]![1])}C${line.slice(1).map(([x, y]) => `${n(x)} ${n(y)}`).join(' ')}` : smooth(line) }),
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

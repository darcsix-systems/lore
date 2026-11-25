import type { Element, ElementContent } from 'hast';
import type { Arrow, LegendItem, Level, Paint, Signal, Timing } from '../../../shared/timing/spec.ts';

type Prop = string | number | boolean | string[] | undefined;

/** The drawing is built as a syntax tree, never as a string, so nothing a document says can become markup. */
const el = (tagName: string, properties: Record<string, Prop> = {}, children: ElementContent[] = []): Element => {
  const clean: Element['properties'] = {};
  for (const [k, v] of Object.entries(properties)) if (v !== undefined) clean[k] = v;
  return { type: 'element', tagName, properties: clean, children };
};
const txt = (value: string): ElementContent => ({ type: 'text', value });
const n = (v: number) => Math.round(v * 100) / 100;
const CHAR = 0.58;                                  // average width of a character, in font sizes

/** A run of ticks with one value. */
interface Seg { level: Level; label: string; from: number; to: number; gaps: number[]; tip: string }

function segmentsOf(s: Signal, count: number): Seg[] {
  const out: Seg[] = [];
  s.ticks.forEach((t, i) => {
    const last = out.at(-1);
    if (!last || t.fresh) out.push({ level: t.level, label: t.label, from: i, to: i + 1, gaps: t.gap ? [i] : [], tip: '' });
    else { last.to = i + 1; if (t.gap) last.gaps.push(i); }
  });
  void count;
  return out;
}

const isHex = (l: Level) => l === 'x' || l === 'bus';
const isPulse = (l: Level) => l === 'p' || l === 'n';

/** Draws a timing diagram. `uid` keeps the ids inside it apart from any other drawing on the page. */
/** Draws a timing diagram. `notes` collects what could not be drawn in full (text cut short or left out), for `lore check`. */
export function drawTiming(t: Timing, uid: string, label: string, notes: string[] = []): Element {
  const st = t.style;
  const TW = st.tickWidth, H = st.rowHeight, N = t.ticks;
  const f = st.fontSize / 12;                         // every text size is a multiple of the base size
  const PAD = Math.max(7, Math.round(H * 0.24));
  const slope = st.slope * TW;
  const lead = st.busEnds === 'square' ? 0 : Math.max(slope, Math.min(6, TW * 0.14));

  const nameW = Math.min(240, Math.max(0, ...t.signals.map(s => s.name.length)) * 12.5 * f * CHAR);
  const gutter = t.groups.length ? 26 : 0;
  const x0 = 10 + gutter * f + nameW + 12;
  const width = x0 + N * TW + 16;

  // Vertical layout, top to bottom.
  let y = 10;
  const titleY = t.title ? (y += 18 * f, y) : 0; if (t.title) y += 8;
  const headerY = t.header ? (y += 14 * f, y) : 0; if (t.header) y += 8;
  const numY = t.numbers ? (y += 12 * f, y) : 0; if (t.numbers) y += 6;
  const rowsTop = y + (t.grid !== 'none' ? 6 : 0);
  const GROUP_GAP = 6;
  const tops: number[] = [];
  let cursor = rowsTop;
  t.signals.forEach((s, i) => {
    tops.push(cursor);
    cursor += H;
    const g = s.group === null ? null : t.groups[s.group]!;
    if (g && g.last === i) cursor += GROUP_GAP;
  });
  const rowsBottom = cursor - (t.groups.length && t.signals.at(-1)!.group !== null ? GROUP_GAP : 0);
  // Below the signals: a lane for the labels of regions, one for each measure placed at the bottom, then the legend.
  const LANE = 22 * f;
  const lanesTop = rowsBottom + 10;
  let laneCount = t.regions.some(g => g.text) ? 1 : 0;
  const bottomLane = new Map<Arrow, number>();
  // Measures at the bottom share a lane when they do not touch, label included.
  const laneUse: Array<Array<[number, number]>> = [];
  const firstMeasureLane = laneCount;
  for (const a of t.arrows) {
    if (a.place !== 'bottom') continue;
    const xa = x0 + a.from.tick * TW, xb = x0 + a.to.tick * TW, mid = (xa + xb) / 2;
    const half = Math.max(Math.abs(xb - xa) / 2, a.text ? (a.text.length * 10.5 * f * CHAR) / 2 : 0) + 6;
    let k = 0;
    while (laneUse[k]?.some(([l, r]) => mid - half < r && mid + half > l)) k++;
    (laneUse[k] ??= []).push([mid - half, mid + half]);
    bottomLane.set(a, firstMeasureLane + k);
  }
  laneCount += laneUse.length;
  const lanesBottom = lanesTop + laneCount * LANE;
  const LEGEND_LINE = 18 * f;
  const legendPlaced: Array<{ item: LegendItem; x: number; line: number }> = [];
  let legendLines = 0;
  if (t.legend.length) {
    let lx = 10;
    for (const item of t.legend) {
      const w = (item.swatch ? 18 : 0) + item.text.length * 11.5 * f * CHAR + 22;
      if (lx > 10 && lx + w > width) { lx = 10; legendLines++; }
      legendPlaced.push({ item, x: lx, line: legendLines });
      lx += w;
    }
    legendLines++;
  }
  const legendTop = lanesBottom + (laneCount ? 4 : 10);
  const legendBottom = t.legend.length ? legendTop + legendLines * LEGEND_LINE : lanesBottom;
  const footerY = t.footer ? legendBottom + 6 + 14 * f : 0;
  const height = (t.footer ? footerY + 8 : legendBottom + 8) + (t.grid !== 'none' && !laneCount && !t.legend.length ? 6 : 0);

  const xt = (tick: number) => x0 + tick * TW;
  const body: Element[] = [];
  const defs: Element[] = [];

  if (t.title) body.push(el('text', { className: ['tm-title'], x: 10, y: n(titleY) }, [txt(t.title)]));
  if (t.header) body.push(el('text', { className: ['tm-header'], x: 10, y: n(headerY) }, [txt(t.header)]));

  if (t.numbers) for (let i = 0; i < N; i++) body.push(el('text', { className: ['tm-num'], x: n(xt(i + 0.5)), y: n(numY) }, [txt(String(t.first + i))]));
  if (t.grid !== 'none') {
    for (let i = 0; i <= N; i++) {
      const full = t.grid === 'full';
      body.push(el('line', { className: full ? ['tm-grid', 'tm-grid-full'] : ['tm-grid'], strokeWidth: st.gridWidth, x1: n(xt(i)), y1: n(rowsTop - 6), x2: n(xt(i)), y2: n(full ? rowsBottom + 4 : rowsTop - 1) }));
      if (!full) body.push(el('line', { className: ['tm-grid'], strokeWidth: st.gridWidth, x1: n(xt(i)), y1: n(rowsBottom + 1), x2: n(xt(i)), y2: n(rowsBottom + 6) }));
    }
  }

  // A colour for a shape: a palette class, or fixed hex in the style attribute (the shape then draws in currentColor).
  const paintProps = (p: Paint): Record<string, Prop> => ('palette' in p ? { className: [`tm-c${p.palette}`] } : { style: `color:${p.hex}` });

  // Regions are shaded behind the waves, with a bracket and a label below.
  t.regions.forEach(g => {
    const a = xt(g.from), z = xt(g.to);
    body.push(el('g', paintProps(g.paint), [el('rect', { className: ['tm-region'], x: n(a), y: n(rowsTop - (t.grid !== 'none' ? 6 : 0)), width: n(z - a), height: n(rowsBottom - rowsTop + (t.grid !== 'none' ? 6 : 0)) })]));
    if (g.text) {
      // The label is centred under the bracket and may be wider than it: a short span can have a long note.
      const ly = lanesTop + 2;
      body.push(el('path', { className: ['tm-bracket'], strokeWidth: st.gridWidth, d: `M${n(a + 1)} ${n(ly)}V${n(ly + 5)}H${n(z - 1)}V${n(ly)}` }));
      body.push(el('text', { className: ['tm-region-text'], x: n((a + z) / 2), y: n(ly + 8 + 11 * f) }, [txt(g.text)]));
    }
  });

  // Groups: a bracket and a name at the left.
  t.groups.forEach(g => {
    const a = tops[g.first]! + 4, b = tops[g.last]! + H - 4, bx = 10 + gutter - 8;
    body.push(el('path', { className: ['tm-group-line'], strokeWidth: st.gridWidth * 1.2, d: `M${n(bx + 4)} ${n(a)}H${n(bx)}V${n(b)}H${n(bx + 4)}` }));
    const room = Math.floor((b - a) / (11.5 * f * CHAR));
    const cut = g.name.length > room;
    if (cut) notes.push(`The group name "${g.name}" is cut short: the group is too small for it. Shorten it, or put more signals in the group.`);
    body.push(el('text', { className: ['tm-group-name'], x: n(bx - 5), y: n((a + b) / 2), transform: `rotate(-90 ${n(bx - 5)} ${n((a + b) / 2)})`, dy: '.35em' }, [
      ...(cut ? [el('title', {}, [txt(g.name)])] : []),
      txt(cut ? `${g.name.slice(0, Math.max(1, room - 1))}…` : g.name),
    ]));
  });

  // Where the wave of signal `i` sits, at time `tick`, for arrows to touch it.
  const band = (i: number) => ({ top: tops[i]! + PAD, bot: tops[i]! + H - PAD, mid: tops[i]! + H / 2 });
  const yAt = (i: number, tick: number) => {
    const s = t.signals[i]!, b = band(i);
    const k = Math.min(N - 1, Math.max(0, Math.floor(tick - s.phase)));
    const l = s.ticks[k]!.level;
    return l === '1' ? b.top : l === '0' ? b.bot : b.mid;
  };

  const cutLabels = new Map<string, string[]>();
  t.signals.forEach((s, i) => {
    const b = band(i);
    const yOf = (l: Level) => (l === '1' ? b.top : l === '0' ? b.bot : b.mid);
    const kids: Element[] = [];
    const line: string[] = [];       // outlines and traces
    const segs = segmentsOf(s, N).map(g => ({ ...g, from: g.from + s.phase, to: Math.min(N, g.to + s.phase), gaps: g.gaps.map(k => k + s.phase) })).filter(g => g.from < N);
    const holes = (g: Seg) => g.gaps.map(c => [xt(c + 0.5) - 0.17 * TW, xt(c + 0.5) + 0.17 * TW] as const);
    const slashes: string[] = [];
    const dots: string[] = [];        // high impedance is a dotted line
    const hline = (yy: number, a: number, z: number, hs: ReadonlyArray<readonly [number, number]>, into: string[] = line) => {
      let from = a;
      for (const [h0, h1] of [...hs].sort((p, q) => p[0] - q[0])) {
        if (h1 <= from || h0 >= z) continue;
        if (h0 > from) into.push(`M${n(from)} ${n(yy)}H${n(h0)}`);
        from = Math.max(from, h1);
      }
      if (z > from) into.push(`M${n(from)} ${n(yy)}H${n(z)}`);
    };

    // Before a delayed wave begins, it holds its first value.
    const first = segs[0]!;
    if (s.phase > 0 && first.level !== 'bus' && first.level !== 'x') {
      const lead0 = `M${n(x0)} ${n(isPulse(first.level) ? (first.level === 'p' ? b.bot : b.top) : yOf(first.level))}H${n(xt(first.from))}`;
      (first.level === 'z' ? dots : line).push(lead0);
    }

    let pulse: Array<[number, number]> | null = null;
    const flush = () => { if (pulse) { line.push(`M${pulse.map(([px, py]) => `${n(px)} ${n(py)}`).join('L')}`); pulse = null; } };

    segs.forEach((g, j) => {
      const prev = segs[j - 1], next = segs[j + 1];
      const a = xt(g.from), z = xt(g.to);
      const hs = holes(g);
      for (const c of g.gaps) {
        const gx = xt(c + 0.5);
        for (const side of [-1, 1]) {
          const hx = gx + side * 0.17 * TW;
          slashes.push(`M${n(hx - 2.5)} ${n(b.bot + 4)}L${n(hx + 2.5)} ${n(b.top - 4)}`);
        }
      }
      if (isPulse(g.level)) {
        // A run of clock pulses is one trace.
        const hi = b.top, lo = b.bot;
        if (!pulse) pulse = [];
        // A `p` pulse is high for the first half of its tick, an `n` pulse low: it rests at the other level and is active first.
        const restY = g.level === 'p' ? lo : hi, startY = g.level === 'p' ? hi : lo, midY = restY;
        for (let k = Math.ceil(g.from - 1e-9); k < g.to - 1e-9; k++) {
          const xs = xt(k), xm = xt(k + 0.5), prevY = pulse.at(-1)?.[1];
          if (pulse.length === 0) {
            const early = prev || k > 0;
            pulse.push([early ? xs - slope / 2 : xs, restY], [xs + slope / 2, startY]);
          } else if (prevY !== startY) { pulse.push([xs - slope / 2, prevY!]); pulse.push([xs + slope / 2, startY]); }
          pulse.push([xm - slope / 2, startY], [xm + slope / 2, midY]);
        }
        const endY = midY;
        pulse.push([z - (next ? slope / 2 : 0), endY]);
        if (!(next && isPulse(next.level))) flush();
        return;
      }
      if (isHex(g.level)) {
        const top = b.top, bot = b.bot, mid = b.mid;
        const pts = [[a + lead, top], [z - lead, top], [z, mid], [z - lead, bot], [a + lead, bot], [a, mid]].map(([px, py]) => `${n(px!)},${n(py!)}`).join(' ');
        if (g.level === 'x') {
          const clip = `${uid}-x${i}-${j}`;
          defs.push(el('clipPath', { id: clip }, [el('polygon', { points: pts })]));
          const hatch: string[] = [];
          const hgt = bot - top;
          for (let hx = a - hgt; hx < z; hx += 5) hatch.push(`M${n(hx)} ${n(bot)}L${n(hx + hgt)} ${n(top)}`);
          kids.push(el('polygon', { className: ['tm-tint'], points: pts }));
          kids.push(el('path', { className: ['tm-hatch'], d: hatch.join(''), clipPath: `url(#${clip})` }));
        } else if (st.busFill !== 'none') kids.push(el('polygon', { className: [st.busFill === 'solid' ? 'tm-solid' : 'tm-tint'], points: pts }));
        line.push(`M${n(a + lead)} ${n(top)}L${n(a)} ${n(mid)}L${n(a + lead)} ${n(bot)}M${n(z - lead)} ${n(top)}L${n(z)} ${n(mid)}L${n(z - lead)} ${n(bot)}`);
        hline(top, a + lead, z - lead, hs); hline(bot, a + lead, z - lead, hs);
        if (g.level === 'bus' && g.label) {
          // A label goes in the widest stretch between the breaks, so that a break mark never cuts through it.
          const pieces: Array<[number, number]> = [];
          let from = a;
          for (const [h0, h1] of [...hs].sort((p, q) => p[0] - q[0])) { if (h0 > from) pieces.push([from, h0]); from = Math.max(from, h1); }
          pieces.push([from, z]);
          const [pa, pz] = pieces.reduce((best, p) => (p[1] - p[0] > best[1] - best[0] ? p : best));
          const room = (pz - pa) - (pa === a ? lead : 4) - (pz === z ? lead : 4) - 6;
          const fit = Math.floor(room / (11.5 * f * CHAR));
          const cut = g.label.length > fit;
          if (g.label && (cut || fit < 2)) { const hit = cutLabels.get(s.name) ?? []; hit.push(g.label); cutLabels.set(s.name, hit); }
          if (fit >= 2) {
            // The text sits in the larger of the two stretches either side of a break.
            const cx = (pa + pz) / 2;
            kids.push(el('text', { className: ['tm-bus-text'], fontWeight: st.fontWeight, x: n(cx), y: n(mid), dy: '.35em' }, [
              ...(cut ? [el('title', {}, [txt(g.label)])] : []),
              txt(cut ? `${g.label.slice(0, Math.max(1, fit - 1))}…` : g.label),
            ]));
          }
        }
        if (next && !isHex(next.level)) line.push(`M${n(z)} ${n(mid)}L${n(z + lead)} ${n(yOf(next.level))}`);
        if (prev && !isHex(prev.level)) line.push(`M${n(a)} ${n(mid)}L${n(a - lead)} ${n(yOf(prev.level))}`);
        return;
      }
      // A level (0, 1, or z): a line, with a slope to its neighbours.
      const yy = yOf(g.level);
      // The line is shortened only where it meets an edge: the same level on either side runs straight on.
      const meets = (o: Seg | undefined) => (o ? (isHex(o.level) ? lead : o.level === g.level ? 0 : slope / 2) : 0);
      const startX = a + meets(prev);
      const endX = z - meets(next);
      if (g.level === 'z') {
        // A label sits on the line, which stops either side of it: the background is transparent, so it cannot be covered.
        const hz = [...hs];
        const tw = g.label.length * 11 * f * CHAR + 10;
        if (g.label && endX - startX > tw + 8) {
          const cx = (startX + endX) / 2;
          hz.push([cx - tw / 2, cx + tw / 2]);
          kids.push(el('text', { className: ['tm-z-text'], x: n(cx), y: n(yy), dy: '.35em' }, [txt(g.label)]));
        }
        hline(yy, startX, endX, hz, dots);
      } else hline(yy, startX, endX, hs);
      if (next && !isHex(next.level) && !isPulse(next.level) && yOf(next.level) !== yy) line.push(`M${n(z - slope / 2)} ${n(yy)}L${n(z + slope / 2)} ${n(yOf(next.level))}`);
      if (next && isPulse(next.level) && (next.level === 'p' ? b.bot : b.top) !== yy) line.push(`M${n(z - slope / 2)} ${n(yy)}L${n(z + slope / 2)} ${n(next.level === 'p' ? b.bot : b.top)}`);
    });
    flush();

    const paint = s.paint;
    const cls = ['tm-sig', ...(paint === null ? (s.clock ? ['tm-clock'] : []) : 'palette' in paint ? [`tm-c${paint.palette}`] : [])];
    const g = el('g', { className: cls, style: paint && 'hex' in paint ? `color:${paint.hex}` : undefined }, [
      el('title', {}, [txt(s.name)]),
      ...kids,
      el('path', { className: ['tm-wave'], strokeWidth: st.lineWidth, d: line.join('') }),
      ...(dots.length ? [el('path', { className: ['tm-wave', 'tm-dotted'], strokeWidth: st.lineWidth * 0.8, d: dots.join('') })] : []),
      ...(slashes.length ? [el('path', { className: ['tm-break'], strokeWidth: n(st.lineWidth * 0.8), d: slashes.join('') })] : []),
    ]);
    body.push(el('text', { className: ['tm-name'], fontWeight: st.fontWeight, x: n(x0 - 10), y: n(b.mid), dy: '.35em' }, [txt(s.name)]));
    body.push(g);
  });
  for (const [name, labels] of cutLabels) notes.push(`${labels.length === 1 ? `The bus label "${labels[0]}"` : `${labels.length} bus labels (${labels.slice(0, 3).map(x => `"${x}"`).join(', ')}${labels.length > 3 ? ', ...' : ''})`} on ${name} ${labels.length === 1 ? 'does' : 'do'} not fit and ${labels.length === 1 ? 'is' : 'are'} cut short or left out. Shorten ${labels.length === 1 ? 'it' : 'them'}, or widen the tick (style: { tick-width }).`);

  const k = Math.max(0.8, st.arrowWidth / 1.2);        // heads and dots grow with the line
  const head = (x: number, yy: number, dx: number, dy: number): Element => {
    const len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    const bx = x - ux * 7.5 * k, by = yy - uy * 7.5 * k;
    return el('polygon', { className: ['tm-head'], points: `${n(x)},${n(yy)} ${n(bx - uy * 3.2 * k)},${n(by + ux * 3.2 * k)} ${n(bx + uy * 3.2 * k)},${n(by - ux * 3.2 * k)}` });
  };

  // The level of signal `i` at a point in time; an edge is its middle, so a dot sits on the slope.
  const markY = (i: number, tick: number) => {
    const s = t.signals[i]!, b = band(i), at = tick - s.phase;
    const k = Math.min(N - 1, Math.max(0, Math.floor(at)));
    const here = s.ticks[k]!.level;
    const frac = at - Math.floor(at);
    if ((here === 'p' || here === 'n') && (frac === 0 || frac === 0.5)) return b.mid;
    const y = (l: Level) => (l === '1' ? b.top : l === '0' ? b.bot : b.mid);
    if (frac === 0 && k > 0) { const before = y(s.ticks[k - 1]!.level); const after = y(here); if (before !== after) return (before + after) / 2; }
    return y(here);
  };

  // Arrows go on top of the waves.
  for (const a of t.arrows) {
    if (a.place === 'bottom') {
      // A measure under the signals, with dotted lines down from the two points it measures.
      const xa = xt(a.from.tick), xb = xt(a.to.tick), ly = lanesTop + bottomLane.get(a)! * LANE + LANE / 2;
      const left = Math.min(xa, xb), right = Math.max(xa, xb), mx = (xa + xb) / 2;
      const parts: Element[] = [
        el('path', { className: ['tm-drop'], strokeWidth: st.gridWidth, d: `M${n(xa)} ${n(markY(a.from.signal, a.from.tick))}V${n(ly + 4)}M${n(xb)} ${n(markY(a.to.signal, a.to.tick))}V${n(ly + 4)}` }),
      ];
      const room = right - left - 2 * 8 * k, needs = a.text ? a.text.length * 10.5 * f * CHAR + 8 : 0;
      const inside = !!a.text && needs < room;
      parts.push(el('path', { className: ['tm-arrow'], strokeWidth: st.arrowWidth, d: inside ? `M${n(left)} ${n(ly)}H${n(mx - needs / 2)}M${n(mx + needs / 2)} ${n(ly)}H${n(right)}` : `M${n(left)} ${n(ly)}H${n(right)}` }));
      parts.push(head(left, ly, -1, 0), head(right, ly, 1, 0));
      if (a.text) parts.push(el('text', { className: ['tm-arrow-text', 'tm-mid'], x: n(mx), y: n(inside ? ly : ly + 4 + 10 * f), dy: inside ? '.35em' : undefined }, [txt(a.text)]));
      body.push(el('g', {}, parts));
      continue;
    }
    const xa = xt(a.from.tick), xb = xt(a.to.tick);
    const sameRow = a.from.signal === a.to.signal;
    let ya = yAt(a.from.signal, a.from.tick), yb = yAt(a.to.signal, a.to.tick);
    if (a.kind === '<->' && sameRow) ya = yb = band(a.from.signal).bot + Math.max(3, PAD - 4);
    const parts: Element[] = [];
    const mx = (xa + xb) / 2, my = (ya + yb) / 2;
    const label = a.text;
    if (a.kind === '<->') {
      const room = Math.abs(xb - xa) - 2 * 8;
      const needs = label ? label.length * 10.5 * f * CHAR + 8 : 0;
      const gapHalf = label && needs < room ? needs / 2 : 0;
      const left = Math.min(xa, xb), right = Math.max(xa, xb);
      const dxy = xb - xa, dyy = yb - ya;
      if (gapHalf && Math.abs(dyy) < 1) {
        parts.push(el('path', { className: ['tm-arrow'], strokeWidth: st.arrowWidth, d: `M${n(left)} ${n(ya)}H${n(mx - gapHalf)}M${n(mx + gapHalf)} ${n(ya)}H${n(right)}` }));
      } else parts.push(el('path', { className: ['tm-arrow'], strokeWidth: st.arrowWidth, d: `M${n(xa)} ${n(ya)}L${n(xb)} ${n(yb)}` }));
      parts.push(head(xa, ya, -dxy, -dyy), head(xb, yb, dxy, dyy));
      if (label) parts.push(el('text', { className: ['tm-arrow-text', 'tm-mid'], x: n(mx), y: n(gapHalf && Math.abs(dyy) < 1 ? my : my - 4), dy: gapHalf && Math.abs(dyy) < 1 ? '.35em' : undefined }, [txt(label)]));
    } else if (a.kind === '~>') {
      const ym = Math.abs(yb - ya) < 4 ? ya - 16 : (ya + yb) / 2;
      parts.push(el('path', { className: ['tm-arrow'], strokeWidth: st.arrowWidth, d: `M${n(xa)} ${n(ya)}C${n(xa)} ${n(ym)} ${n(xb)} ${n(ym)} ${n(xb)} ${n(yb - Math.sign(yb - ym || 1) * 6)}` }));
      parts.push(el('circle', { className: ['tm-dot'], cx: n(xa), cy: n(ya), r: n(2.4 * k) }));
      parts.push(head(xb, yb, 0, Math.sign(yb - ym) || 1));
      if (label) parts.push(el('text', { className: ['tm-arrow-text'], x: n(Math.max(xa, xb) + 5), y: n((ya + yb) / 2), dy: '.35em' }, [txt(label)]));
    } else {
      parts.push(el('path', { className: ['tm-arrow'], strokeWidth: st.arrowWidth, d: `M${n(xa)} ${n(ya)}L${n(xb)} ${n(yb)}` }));
      if (a.kind === '->') { parts.push(el('circle', { className: ['tm-dot'], cx: n(xa), cy: n(ya), r: n(2.4 * k) })); parts.push(head(xb, yb, xb - xa, yb - ya)); }
      if (label) parts.push(el('text', { className: ['tm-arrow-text'], x: n(Math.max(xa, xb) + 5), y: n(my), dy: '.35em' }, [txt(label)]));
    }
    body.push(el('g', {}, parts));
  }

  // Marks sit on top of everything else.
  for (const m of t.marks) body.push(el('g', paintProps(m.paint), [el('circle', { className: ['tm-mark'], cx: n(xt(m.at.tick)), cy: n(markY(m.at.signal, m.at.tick)), r: n(3.4 * Math.max(1, f * 0.9)) })]));

  for (const { item, x, line } of legendPlaced) {
    const ly = legendTop + line * LEGEND_LINE + LEGEND_LINE / 2;
    let tx = x;
    if (item.swatch) {
      const sw = item.swatch;
      body.push(el('g', paintProps(sw.paint), [sw.kind === 'mark'
        ? el('circle', { className: ['tm-mark'], cx: n(x + 6), cy: n(ly), r: n(3.4 * Math.max(1, f * 0.9)) })
        : el('rect', { className: ['tm-swatch'], x: n(x), y: n(ly - 5 * f), width: 12, height: n(10 * f), rx: 2 })]));
      tx = x + 18;
    }
    body.push(el('text', { className: ['tm-legend'], x: n(tx), y: n(ly), dy: '.35em' }, [txt(item.text)]));
  }

  if (t.footer) body.push(el('text', { className: ['tm-footer'], x: 10, y: n(footerY) }, [txt(t.footer)]));

  const summary = `Timing diagram with ${t.signals.length} signal${t.signals.length === 1 ? '' : 's'}: ${t.signals.map(s => s.name).join(', ')}.`;
  return el('svg', {
    className: ['tm'], style: `max-width:${n(width)}px`, fontSize: n(st.fontSize), fontFamily: st.font ?? undefined, viewBox: `0 0 ${n(width)} ${n(height)}`, width: n(width), height: n(height),
    role: 'img', ariaLabel: label.replace(/[<>]/g, ''), xmlns: 'http://www.w3.org/2000/svg',
  }, [el('desc', {}, [txt(summary)]), el('defs', {}, defs), ...body]);
}

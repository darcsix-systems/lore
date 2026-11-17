import type { Element, ElementContent } from 'hast';
import type { MilestoneScene, Scene } from './layout.ts';

type Prop = string | number | boolean | string[] | undefined;

/**
 * The drawing is built as a syntax tree, never as a string, so nothing a document says can become markup.
 * Property names are the ones the HTML serialiser expects for SVG (`viewBox`, `clipPath`, ...).
 */
const el = (tagName: string, properties: Record<string, Prop> = {}, children: ElementContent[] = []): Element => {
  const clean: Element['properties'] = {};
  for (const [k, v] of Object.entries(properties)) if (v !== undefined) clean[k] = v;
  return { type: 'element', tagName, properties: clean, children };
};
const txt = (value: string): ElementContent => ({ type: 'text', value });
const n = (v: number) => Math.round(v * 100) / 100;
const cls = (...c: Array<string | false | null | undefined>) => c.filter(Boolean) as string[];

function symbol(m: MilestoneScene, cy: number): Element {
  const { x: cx } = m;
  const c = cls('tl-ms', m.color !== null && `tl-ms-c${m.color}`);
  const poly = (pts: Array<[number, number]>) => el('polygon', { className: c, points: pts.map(([a, b]) => `${n(a)},${n(b)}`).join(' ') });
  switch (m.symbol) {
    case 'circle': return el('circle', { className: c, cx: n(cx), cy: n(cy), r: 6.5 });
    case 'triangle': return poly([[cx, cy - 8], [cx + 7.5, cy + 6], [cx - 7.5, cy + 6]]);
    case 'flag': return el('g', {}, [
      // The pole is drawn like the error bars: a dark outline under a light line, so it shows on any background.
      el('line', { className: ['tl-pole-halo'], x1: n(cx), y1: n(cy - 11), x2: n(cx), y2: n(cy + 9) }),
      el('line', { className: ['tl-pole'], x1: n(cx), y1: n(cy - 11), x2: n(cx), y2: n(cy + 9) }),
      poly([[cx, cy - 11], [cx + 13, cy - 5.5], [cx, cy]]),
    ]);
    case 'star': {
      const pts: Array<[number, number]> = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 9 : 3.8, a = (Math.PI / 5) * i - Math.PI / 2;
        pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
      }
      return poly(pts);
    }
    default: return poly([[cx, cy - 8.5], [cx + 8.5, cy], [cx, cy + 8.5], [cx - 8.5, cy]]);
  }
}

/** Draws a laid-out timeline. `uid` keeps the ids of this drawing apart from any other on the page. */
export function drawScene(s: Scene, uid: string, label: string): Element {
  const hatch = `${uid}-hatch`;
  const defs: Element[] = [
    el('pattern', { id: hatch, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, [
      el('line', { className: ['tl-hatch-line'], x1: 0, y1: 0, x2: 0, y2: 6 }),
    ]),
  ];
  const body: Element[] = [];

  if (s.title) body.push(el('text', { className: ['tl-title'], x: s.plotX0 > 20 ? 8 : 18, y: n(s.title.y) }, [txt(s.title.text)]));

  // Axis tiers.
  for (const tier of s.tiers) {
    for (const c of tier.cells) {
      body.push(el('line', { className: ['tl-tier-sep'], x1: n(c.x0), y1: n(tier.y + 2), x2: n(c.x0), y2: n(tier.y + 20) }));
      if (c.label) body.push(el('text', { className: cls('tl-tier-text', tier.major && 'tl-major'), x: n((c.x0 + c.x1) / 2), y: n(tier.y + 14) }, [txt(c.label)]));
    }
  }
  body.push(el('line', { className: ['tl-axis'], x1: n(s.plotX0), y1: n(s.axisY), x2: n(s.plotX1), y2: n(s.axisY) }));
  if (s.gridMode !== 'none') {
    for (const g of s.grid) {
      body.push(el('line', {
        className: cls('tl-grid', g.major && 'tl-grid-major'),
        x1: n(g.x), y1: n(s.axisY), x2: n(g.x), y2: n(s.gridMode === 'full' ? s.bottomY : s.axisY + 5),
      }));
    }
  }

  // Rows.
  s.rows.forEach((r, i) => {
    if (r.label) {
      const max = Math.floor((s.plotX0 - 18) / (13 * 0.58));
      const cut = r.label.length > max;
      body.push(el('text', { className: ['tl-row-label'], x: 8, y: n(r.midY), dy: '.35em' }, [
        ...(cut ? [el('title', {}, [txt(r.label)])] : []),
        txt(cut ? `${r.label.slice(0, Math.max(1, max - 1))}…` : r.label),
      ]));
    }
    if (r.track) body.push(el('line', { className: ['tl-track'], x1: n(s.plotX0), y1: n(r.midY), x2: n(s.plotX1), y2: n(r.midY) }));

    if (r.phases.length) {
      const a = Math.min(...r.phases.map(p => p.x0)), b = Math.max(...r.phases.map(p => p.x1));
      const clip = `${uid}-row${i}`;
      defs.push(el('clipPath', { id: clip }, [el('rect', { x: n(a), y: n(r.barY), width: n(b - a), height: s.barH, rx: 6 })]));
      body.push(el('g', { clipPath: `url(#${clip})` }, r.phases.flatMap((p, j): Element[] => [
        el('g', { className: ['tl-phase'] }, [
          el('title', {}, [txt(p.title)]),
          el('rect', { className: ['tl-seg'], fill: p.fill, x: n(p.x0), y: n(r.barY), width: n(p.x1 - p.x0), height: s.barH }),
        ]),
        ...(j > 0 ? [el('line', { className: ['tl-sep'], x1: n(p.x0), y1: n(r.barY), x2: n(p.x0), y2: n(r.barY + s.barH) })] : []),
      ])));
      for (const p of r.phases) {
        // A bar cut off by the edge of the axis gets an arrow pointing out of it.
        const arrow = (x: number, dir: 1 | -1) => body.push(el('path', { className: ['tl-cont'], stroke: p.on, d: `M${n(x + 5 * dir)} ${n(r.midY - 4.5)}L${n(x)} ${n(r.midY)}L${n(x + 5 * dir)} ${n(r.midY + 4.5)}` }));
        if (p.fromBefore) arrow(p.x0 + 4, 1);
        if (p.toAfter) arrow(p.x1 - 4, -1);
        if (p.label) body.push(el('text', { className: ['tl-seg-text'], fill: p.on, x: n(p.labelX), y: n(r.midY), dy: '.35em' }, [txt(p.label)]));
        if (p.tint && p.tint.x1 - p.tint.x0 > 0.5) {
          const box = { x: n(p.tint.x0), y: n(r.barY), width: n(p.tint.x1 - p.tint.x0), height: s.barH, rx: 3 };
          body.push(el('g', { className: ['tl-phase'] }, [
            el('title', {}, [txt(p.title)]),
            el('rect', { ...box, className: ['tl-tint'], fill: p.fill }),
            el('rect', { ...box, className: ['tl-hatch'], fill: `url(#${hatch})` }),
          ]));
        }
      }
    }

    for (const m of r.milestones) {
      const parts: Element[] = [el('title', {}, [txt(m.title)])];
      if (m.leader) parts.push(el('line', { className: ['tl-leader'], x1: n(m.x), y1: n(m.labelY + 3), x2: n(m.x), y2: n(r.midY - 8) }));
      if (m.whisker) {
        const { x0, x1 } = m.whisker, y = n(r.midY);
        for (const c of ['tl-wh-halo', 'tl-wh']) {
          parts.push(el('path', { className: [c], d: `M${n(x0)} ${y}H${n(x1)}M${n(x0)} ${y - 5}V${y + 5}M${n(x1)} ${y - 5}V${y + 5}` }));
        }
      }
      parts.push(symbol(m, r.midY));
      parts.push(el('text', { className: ['tl-ms-label'], x: n(m.labelX), y: n(m.labelY) }, [txt(m.name)]));
      body.push(el('g', { className: ['tl-milestone'] }, parts));
    }
  });

  if (s.today) {
    body.push(el('line', { className: ['tl-today'], x1: n(s.today.x), y1: n(s.axisY), x2: n(s.today.x), y2: n(s.bottomY) }));
    body.push(el('text', { className: ['tl-today-label'], x: n(s.today.x), y: n(s.today.y + 4) }, [txt('Today')]));
  }

  for (const l of s.legend) {
    const g: Element[] = [];
    if (l.kind === 'phase') {
      // One colour is a plain swatch; two colours (a ramp) are shown side by side.
      const w = 12 / l.fills.length;
      l.fills.forEach((f, i) => g.push(el('rect', { className: ['tl-seg'], fill: f, x: n(l.x + i * w), y: n(l.y - 5), width: w, height: 10, rx: l.fills.length === 1 ? 2.5 : undefined })));
    }
    else if (l.kind === 'milestone') g.push(el('polygon', { className: ['tl-ms'], points: `${n(l.x + 6)},${n(l.y - 6)} ${n(l.x + 12)},${n(l.y)} ${n(l.x + 6)},${n(l.y + 6)} ${n(l.x)},${n(l.y)}` }));
    else {
      g.push(el('rect', { className: ['tl-swatch-tint'], x: n(l.x), y: n(l.y - 5), width: 12, height: 10, rx: 2 }));
      g.push(el('rect', { className: ['tl-hatch'], fill: `url(#${hatch})`, x: n(l.x), y: n(l.y - 5), width: 12, height: 10, rx: 2 }));
    }
    g.push(el('text', { className: ['tl-legend-text'], x: n(l.x + 18), y: n(l.y), dy: '.35em' }, [txt(l.text)]));
    body.push(el('g', {}, g));
  }

  return el('svg', {
    className: ['tl'], viewBox: `0 0 ${n(s.width)} ${n(s.height)}`, width: n(s.width), height: n(s.height),
    // `<` is legal in an HTML attribute but not in the XML of an SVG file, so the label has none.
    role: 'img', ariaLabel: label.replace(/[<>]/g, ''), xmlns: 'http://www.w3.org/2000/svg',
  }, [el('desc', {}, [txt(s.summary)]), el('defs', {}, defs), ...body]);
}

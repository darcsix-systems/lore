import { AVG_DAYS, UNITS, ceilTo, dateLabel, floorTo, nextPeriod, periodLabels } from '../../../shared/timeline/dates.ts';
import type { Unit } from '../../../shared/timeline/dates.ts';
import { LIMITS, TimelineError } from '../../../shared/timeline/spec.ts';
import type { MilestoneSymbol, Timeline } from '../../../shared/timeline/spec.ts';

/** Everything is in SVG units. The picture is scaled to the width of the page, so these are proportions, not pixels. */
export const WIDTH = 960;
const PAD_R = 18;
const TIER_H = 20;
const BAR_H = 22;
const LABEL_LINE = 14;
const MAX_LABEL_LEVELS = 3;
const TARGET_CELLS = 24;

/** There is no browser here to measure text, so this is an estimate for a typical sans-serif face. */
export const textWidth = (s: string, size: number) => s.length * size * 0.58;

export interface TierCell { x0: number; x1: number; label: string | null }
export interface PhaseScene { x0: number; x1: number; fill: string; on: string; name: string; label: string | null; labelX: number; tint: { x0: number; x1: number } | null; title: string; fromBefore: boolean; toAfter: boolean }
export interface MilestoneScene {
  x: number; symbol: MilestoneSymbol; color: number | null; name: string; title: string;
  labelX: number; labelY: number; leader: boolean; whisker: { x0: number; x1: number } | null;
}
export interface RowScene {
  label: string | null; barY: number; midY: number; top: number; bottom: number;
  phases: PhaseScene[]; milestones: MilestoneScene[];
  /** A faint line across a row that has milestones but no phases. */
  track: boolean;
}
export interface LegendItem { x: number; y: number; kind: 'phase' | 'milestone' | 'margin'; fills: string[]; text: string }

export interface Scene {
  width: number; height: number; barH: number;
  plotX0: number; plotX1: number;
  title: { y: number; text: string } | null;
  tiers: Array<{ y: number; major: boolean; cells: TierCell[] }>;
  gridMode: 'none' | 'tick' | 'full';
  grid: Array<{ x: number; major: boolean }>;
  axisY: number; bottomY: number;
  rows: RowScene[];
  today: { x: number; y: number } | null;
  legend: LegendItem[];
  summary: string;
}

const PARENT: Record<Unit, Unit | null> = { day: 'month', week: 'month', month: 'year', quarter: 'year', year: null };

function autoUnit(days: number): Unit {
  return UNITS.find(u => days / AVG_DAYS[u] <= TARGET_CELLS) ?? 'year';
}

/** The widest part of [a, b] not covered by any of the intervals, or null when all of it is covered. */
function widestGap(a: number, b: number, covered: Array<[number, number]>): [number, number] | null {
  let gaps: Array<[number, number]> = [[a, b]];
  for (const [c0, c1] of covered) {
    gaps = gaps.flatMap(([g0, g1]): Array<[number, number]> => {
      if (c1 <= g0 || c0 >= g1) return [[g0, g1]];
      return ([[g0, Math.min(g1, c0)], [Math.max(g0, c1), g1]] as Array<[number, number]>).filter(([x, y]) => y - x > 0);
    });
  }
  return gaps.reduce<[number, number] | null>((best, g) => (!best || g[1] - g[0] > best[1] - best[0] ? g : best), null);
}

/** A phase of no length (0d) is not drawn; it exists to hold a colour, a type and an id. */
const drawn = (p: { start: number; end: number }) => p.end > p.start;

export function layout(t: Timeline): Scene {
  // The extent of what is drawn, including the margins.
  let min = Infinity, max = -Infinity;
  for (const r of t.rows) {
    for (const p of r.phases.filter(drawn)) { min = Math.min(min, p.start, p.lo); max = Math.max(max, p.end, p.hi); }
    for (const m of r.milestones) { min = Math.min(min, m.lo); max = Math.max(max, m.hi); }
  }
  // With a start date, work before it does not count towards the extent.
  if (t.start !== null) {
    max = -Infinity;
    for (const r of t.rows) {
      for (const p of r.phases.filter(drawn)) if (p.end > t.start) max = Math.max(max, p.end, p.hi);
      for (const m of r.milestones) if (m.hi >= t.start) max = Math.max(max, m.hi);
    }
    min = t.start;
  }
  if (!t.range && !Number.isFinite(min)) throw new TimelineError('There is nothing to draw: add phases or milestones to a row.');

  const ws = t.axis.weekStart;
  const span = t.range ? t.range.end - t.range.start : max - min;
  const fine: Unit = t.axis.unit ?? t.axis.labels?.[0] ?? autoUnit(span);
  const tierUnits: Unit[] = t.axis.labels ?? (PARENT[fine] ? [fine, PARENT[fine]!] : [fine]);   // finest first

  // Without an explicit range the axis starts and ends on whole units, so nothing sits against the edge unless it should.
  const rs = t.range ? t.range.start : t.start !== null ? t.start : floorTo(min, fine, ws);
  let re = t.range ? t.range.end : ceilTo(max, fine, ws);
  if (re <= rs) re = nextPeriod(rs, fine);
  for (const u of new Set([fine, ...tierUnits])) {
    if ((re - rs) / AVG_DAYS[u] > LIMITS.ticks) throw new TimelineError(`The ${u} axis would have about ${Math.round((re - rs) / AVG_DAYS[u])} divisions over this range. Use a coarser unit.`);
  }

  // Row labels sit in a gutter on the left.
  const widest = Math.max(0, ...t.rows.map(r => textWidth(r.label, 13)));
  const x0 = widest > 0 ? Math.min(230, Math.max(96, widest + 28)) : 18;
  const x1 = WIDTH - PAD_R;
  const xOf = (day: number) => x0 + ((day - rs) / (re - rs)) * (x1 - x0);
  const clampX = (x: number) => Math.min(x1, Math.max(x0, x));

  let y = 8;
  const title = t.title ? { y: y + 16, text: t.title } : null;
  if (title) y += 34;

  // Axis tiers, coarsest on top.
  const tiers: Scene['tiers'] = [];
  const ordered = [...tierUnits].reverse();
  ordered.forEach((u, i) => {
    const cells: TierCell[] = [];
    for (let s = floorTo(rs, u, ws); s < re; s = nextPeriod(s, u)) {
      const a = Math.max(s, rs), b = Math.min(nextPeriod(s, u), re);
      const w = xOf(b) - xOf(a);
      const label = periodLabels(s, u, t.axis.format, ws).find(l => textWidth(l, 11) + 8 <= w) ?? null;
      cells.push({ x0: xOf(a), x1: xOf(b), label });
    }
    tiers.push({ y: y + i * TIER_H, major: i < ordered.length - 1, cells });
  });
  y += ordered.length * TIER_H + 6;
  const axisY = y;

  const grid: Scene['grid'] = [];
  const majorUnit = tierUnits[tierUnits.length - 1]!;
  const fineStarts: number[] = [];
  for (let s = floorTo(rs, fine, ws); s < re; s = nextPeriod(s, fine)) if (s > rs) fineStarts.push(s);
  const spacing = (x1 - x0) / Math.max(1, (re - rs) / AVG_DAYS[fine]);
  if (spacing >= 6) for (const s of fineStarts) grid.push({ x: xOf(s), major: floorTo(s, majorUnit, ws) === s && majorUnit !== fine });

  // Rows.
  const typesShown = new Set<string>();
  const colorsUsed: Array<{ name: string; fill: string }> = [];
  let anyMilestone = false, anyMargin = false;
  const rows: RowScene[] = [];
  for (const r of t.rows) {
    const top = y;
    // Milestone labels go above the bar, stacked in levels when they would collide.
    const ms = r.milestones.filter(m => m.date >= rs && m.date <= re).sort((a, b) => a.date - b.date);
    const ends: number[] = [];
    const placed = ms.map(m => {
      const x = xOf(m.date);
      const w = textWidth(m.name, 11.5);
      const left = Math.min(WIDTH - 4 - w, Math.max(4, x - w / 2));
      let level = ends.findIndex(e => e + 8 <= left);
      if (level < 0) {
        if (ends.length < MAX_LABEL_LEVELS) level = ends.length;
        else level = ends.indexOf(Math.min(...ends));
      }
      ends[level] = left + w;
      return { m, x, left, level };
    });
    const levels = ends.length;
    const barY = top + 8 + (levels ? levels * LABEL_LINE + 4 : 0);
    const midY = barY + BAR_H / 2;

    const clampedMs = placed.map(({ m, x }) => ({ x, lo: clampX(xOf(m.lo)), hi: clampX(xOf(m.hi)), margined: m.lo !== m.hi }));
    // Places a phase label in the widest stretch of its segment that nothing else is drawn over.
    const visible = r.phases.filter(p => drawn(p) && p.end > rs && p.start < re);
    const tints = visible.map(p => (p.lo !== p.hi ? ([clampX(xOf(p.lo)), clampX(xOf(p.hi))] as [number, number]) : null));
    const occupied: Array<[number, number]> = [
      ...visible.flatMap(p => [...(p.start < rs ? [[x0, x0 + 16] as [number, number]] : []), ...(p.end > re ? [[x1 - 16, x1] as [number, number]] : [])]),
      ...tints.filter((t): t is [number, number] => t !== null),
      ...clampedMs.map(m => (m.margined ? [m.lo - 3, m.hi + 3] : [m.x - 10, m.x + 10]) as [number, number]),
    ];

    const phases: PhaseScene[] = visible.map((p, k) => {
      const a = clampX(xOf(p.start)), b = clampX(xOf(p.end));
      const gap = widestGap(a, b, occupied);
      const room = gap ? gap[1] - gap[0] - 12 : 0;
      const maxChars = Math.floor(room / (11.5 * 0.58));
      const label = !gap ? null : textWidth(p.name, 11.5) <= room ? p.name : maxChars >= 4 ? `${p.name.slice(0, maxChars - 1)}…` : null;
      const margined = p.lo !== p.hi;
      if (margined) anyMargin = true;
      if (p.type !== null) typesShown.add(p.type);
      if (p.type === null && !colorsUsed.some(c => c.name === p.name && c.fill === p.fill)) colorsUsed.push({ name: p.name, fill: p.fill });
      const tint = tints[k];
      return {
        x0: a, x1: b, fill: p.fill, on: p.on, name: p.name, label, labelX: gap ? (gap[0] + gap[1]) / 2 : (a + b) / 2,
        tint: tint ? { x0: tint[0], x1: tint[1] } : null, fromBefore: p.start < rs, toAfter: p.end > re,
        title: `${p.name}: ${dateLabel(p.start)} to ${dateLabel(p.end)}${margined ? ` (end between ${dateLabel(p.lo)} and ${dateLabel(p.hi)})` : ''}`,
      };
    });

    const milestones: MilestoneScene[] = placed.map(({ m, x, left, level }) => {
      anyMilestone = true;
      const margined = m.lo !== m.hi;
      if (margined) anyMargin = true;
      return {
        x, symbol: m.symbol, color: m.color, name: m.name,
        title: `${m.name}: ${dateLabel(m.date)}${margined ? ` (between ${dateLabel(m.lo)} and ${dateLabel(m.hi)})` : ''}`,
        labelX: left, labelY: barY - 6 - level * LABEL_LINE, leader: level > 0,
        whisker: margined ? { x0: clampX(xOf(m.lo)), x1: clampX(xOf(m.hi)) } : null,
      };
    });

    y = barY + BAR_H + 14;
    rows.push({ label: r.label || null, barY, midY, top, bottom: y, phases, milestones, track: phases.length === 0 });
  }
  const bottomY = y;

  const todayX = t.today !== null && t.today >= rs && t.today <= re ? xOf(t.today) : null;
  if (todayX !== null) y += 16;

  // Legend: each type, then each phase that has no type (the others are named on the bars), then the symbols in use.
  const legendDefs: Array<Omit<LegendItem, 'x' | 'y'>> = [
    ...t.types.filter(ty => typesShown.has(ty.name)).map(ty => ({ kind: 'phase' as const, fills: ty.colors, text: ty.name })),
    ...colorsUsed.map(c => ({ kind: 'phase' as const, fills: [c.fill], text: c.name })),
  ];
  if (anyMilestone) legendDefs.push({ kind: 'milestone', fills: [], text: 'Milestone' });
  if (anyMargin) legendDefs.push({ kind: 'margin', fills: [], text: 'Date uncertainty' });
  const legend: LegendItem[] = [];
  let lx = x0, ly = y + 10;
  for (const d of legendDefs) {
    const w = 18 + textWidth(d.text, 11.5) + 20;
    if (lx + w > x1 && lx > x0) { lx = x0; ly += 20; }
    legend.push({ ...d, x: lx, y: ly });
    lx += w;
  }
  const height = legend.length ? ly + 22 : y + 6;

  const summary = t.rows.map(r => {
    const bits = [...r.phases.filter(drawn).map(p => `${p.name} ${dateLabel(p.start)} to ${dateLabel(p.end)}`), ...r.milestones.map(m => `${m.name} ${dateLabel(m.date)}`)];
    return `${r.label || 'Row'}: ${bits.join('; ')}`;
  }).join('. ');

  return {
    width: WIDTH, height, barH: BAR_H, plotX0: x0, plotX1: x1, title, tiers, gridMode: t.axis.gridlines, grid, axisY, bottomY, rows,
    today: todayX === null ? null : { x: todayX, y: bottomY + 12 }, legend, summary,
  };
}

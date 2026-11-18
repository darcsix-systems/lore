import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { unified } from 'unified';
import rehypeParse from 'rehype-parse';
import { visit } from 'unist-util-visit';
import { newContext, renderDocument } from '../src/server/render/index.ts';
import { parseDate, parseMargin, shift, toDay, fromDay, isoWeek, periodLabels, floorTo, nextPeriod, todayDay } from '../src/shared/timeline/dates.ts';
import { parseTimeline, TimelineError } from '../src/shared/timeline/spec.ts';
import { layout } from '../src/server/render/timeline/layout.ts';
import type { CheckProblem } from '../src/server/render/types.ts';

const NOW = toDay(2026, 6, 15);

const CHIP = `
title: Chip X programme
today: true
rows:
  - label: Chip X
    start: 2026-01-05
    phases:
      - { name: Development, end: 2026-09-30, margin: 2w }
      - { name: Manufacture, duration: 4m, margin: -1w/+3w }
      - { name: Packaging, end: 2027-03 }
    milestones:
      - { name: Spec freeze, date: 2026-03-01 }
      - { name: Tape-out, date: 2026-09-30, margin: 1w, symbol: flag }
      - { name: First silicon, date: 2027-01-20, margin: 2w/6w, symbol: star }
`;

describe('dates', () => {
  it('reads days, months, quarters and years, and ends mean the end of the period', () => {
    expect(parseDate('2026-03-14', 'start')).toBe(toDay(2026, 3, 14));
    expect(parseDate('2026-03', 'start')).toBe(toDay(2026, 3, 1));
    expect(parseDate('2026-03', 'end')).toBe(toDay(2026, 4, 1));
    expect(parseDate('2026-Q2', 'start')).toBe(toDay(2026, 4, 1));
    expect(parseDate('2026-Q4', 'end')).toBe(toDay(2027, 1, 1));
    expect(parseDate('2026', 'end')).toBe(toDay(2027, 1, 1));
  });
  it('refuses things that are not dates', () => {
    for (const bad of ['2026-02-30', '2026-13', '2026-Q5', 'tomorrow', '03/04/2026', '1800', '']) expect(parseDate(bad, 'start')).toBeNull();
  });
  it('shifts by calendar months without overflowing', () => {
    expect(fromDay(shift(toDay(2026, 1, 31), { n: 1, unit: 'm' }, 1))).toEqual({ y: 2026, m: 2, d: 28 });
    expect(fromDay(shift(toDay(2026, 3, 31), { n: 1, unit: 'm' }, -1))).toEqual({ y: 2026, m: 2, d: 28 });
    expect(fromDay(shift(toDay(2026, 12, 15), { n: 1, unit: 'y' }, 1))).toEqual({ y: 2027, m: 12, d: 15 });
  });
  it('reads margins: symmetric, and early/late', () => {
    expect(parseMargin('2w')).toEqual({ early: { n: 2, unit: 'w' }, late: { n: 2, unit: 'w' } });
    expect(parseMargin('±3d')).toEqual({ early: { n: 3, unit: 'd' }, late: { n: 3, unit: 'd' } });
    expect(parseMargin('-1w/+3w')).toEqual({ early: { n: 1, unit: 'w' }, late: { n: 3, unit: 'w' } });
    expect(parseMargin('2')).toBeNull();
    expect(parseMargin('1w/2w/3w')).toBeNull();
  });
  it('numbers weeks the ISO way', () => {
    expect(isoWeek(toDay(2026, 1, 5), 1)).toBe(2);      // Monday 5 Jan 2026
    expect(isoWeek(toDay(2024, 12, 30), 1)).toBe(1);    // belongs to 2025's week 1
    expect(isoWeek(toDay(2021, 1, 4), 1)).toBe(1);
    expect(isoWeek(toDay(2020, 12, 28), 1)).toBe(53);   // 2020 had 53 weeks
    expect(isoWeek(toDay(2021, 1, 3), 0)).toBe(1);      // a week that starts on Sunday takes its number from the Monday
  });
  it('snaps to period boundaries', () => {
    expect(fromDay(floorTo(toDay(2026, 5, 20), 'quarter', 1))).toEqual({ y: 2026, m: 4, d: 1 });
    expect(fromDay(floorTo(toDay(2026, 5, 20), 'week', 1))).toEqual({ y: 2026, m: 5, d: 18 });
    expect(fromDay(floorTo(toDay(2026, 5, 20), 'week', 0))).toEqual({ y: 2026, m: 5, d: 17 });
    expect(fromDay(nextPeriod(toDay(2026, 10, 1), 'quarter'))).toEqual({ y: 2027, m: 1, d: 1 });
  });
  it('offers labels from long to short', () => {
    expect(periodLabels(toDay(2026, 4, 1), 'quarter', 'long', 1)).toEqual(['Q2 2026', 'Q2', '2']);
    expect(periodLabels(toDay(2026, 4, 1), 'month', 'short', 1)).toEqual(['Apr', '04']);
    expect(periodLabels(toDay(2026, 4, 1), 'year', 'numeric', 1)).toEqual(['2026']);
  });
});

describe('parsing', () => {
  it('chains phases from the row start and applies margins to their ends', () => {
    const t = parseTimeline(CHIP, NOW);
    const [dev, man, pkg] = t.rows[0]!.phases;
    expect(dev!.start).toBe(toDay(2026, 1, 5));
    expect(dev!.end).toBe(toDay(2026, 9, 30));
    expect(dev!.hi - dev!.end).toBe(14);
    expect(man!.start).toBe(dev!.end);                       // no start: continues from the last end
    expect(fromDay(man!.end)).toEqual({ y: 2027, m: 1, d: 30 });
    expect(man!.end - man!.lo).toBe(7);
    expect(man!.hi - man!.end).toBe(21);
    expect(pkg!.end).toBe(toDay(2027, 4, 1));                // a month as an end is its last day
    expect(new Set([dev!.fill, man!.fill, pkg!.fill]).size).toBe(3);
    expect(t.today).toBe(NOW);
  });
  it('gives a phase name the same colour in every row', () => {
    const t = parseTimeline('rows:\n  - start: 2026-01\n    phases: [{ name: A, end: 2026-02 }, { name: B, end: 2026-03 }]\n  - start: 2026-01\n    phases: [{ name: B, end: 2026-02 }]', NOW);
    expect(t.rows[1]!.phases[0]!.fill).toBe(t.rows[0]!.phases[1]!.fill);
  });
  describe('start', () => {
    const src = (extra: string) => `${extra}\nrows:\n  - start: 2025-01\n    phases: [{ name: Old, end: 2026-06 }, { name: New, end: 2026-09 }]`;
    it('sets where the axis begins, with the end fitting the content', () => {
      expect(parseTimeline(src('start: 2026-03'), NOW).start).toBe(toDay(2026, 3, 1));
      expect(parseTimeline(src(''), NOW).start).toBeNull();
    });
    it('refuses start with range, or a start after everything', () => {
      expect(() => parseTimeline(src('start: 2026-03\nrange: 2026-01 .. 2027-01'), NOW)).toThrow(/either start or range/);
      expect(() => parseTimeline(src('start: 2030-01'), NOW)).toThrow(/nothing to draw/);
    });
    it('draws a bar begun earlier cut at the edge, with an arrow, and a shorter axis', async () => {
      const { html } = await md('```timeline\n' + src('start: 2026-03') + '\n```');
      expect(html).toContain('tl-cont');
      expect(html).not.toContain('>2025<');
    });
  });
  describe('zero-length phases', () => {
    const SRC = 'rows:\n  - start: 2026-01\n    type: t\n    phases: [{ name: Ghost, duration: 0d }, { name: Real, end: 2026-03 }, { name: Edge, duration: 0w }]';
    it('are allowed, hold their place in the colour sequence, and are not drawn', () => {
      const t = parseTimeline(SRC, NOW);
      const [ghost, real, edge] = t.rows[0]!.phases;
      expect(ghost!.end).toBe(ghost!.start);
      expect(new Set([ghost!.fill, real!.fill, edge!.fill]).size).toBe(3);   // each has its own shade
      expect(layout(t).rows[0]!.phases.map(p => p.name)).toEqual(['Real']);
    });
    it('do not widen the axis or add to the legend', () => {
      const t = parseTimeline('rows:\n  - start: 2026-01\n    phases: [{ name: Real, end: 2026-02 }, { name: Far, type: x, duration: 0d, start: 2030-01 }]', NOW);
      const s = layout(t);
      expect(s.legend.map(l => l.text)).toEqual(['Real']);
      expect(s.summary).not.toContain('Far');
    });
  });
  describe('after', () => {
    const src = (ms: string) => `rows:\n  - start: 2026-01-05\n    phases: [{ name: Build, duration: 34w }, { name: Test, duration: 6w }]\n    milestones: [${ms}]`;
    it('puts a milestone at the end of a named phase', () => {
      const t = parseTimeline(src('{ name: Done, after: Build }'), NOW);
      expect(t.rows[0]!.milestones[0]!.date).toBe(t.rows[0]!.phases[0]!.end);
    });
    it('finds a phase by its id, which wins over a name, and keeps the long name for display', () => {
      const t = parseTimeline('rows:\n  - start: 2026-01-05\n    phases: [{ name: Silicon build and bring-up, id: si, duration: 34w }, { name: si, duration: 2w }]\n    milestones: [{ name: M, after: si }]', NOW);
      expect(t.rows[0]!.milestones[0]!.date).toBe(t.rows[0]!.phases[0]!.end);
      expect(t.rows[0]!.phases[0]!.name).toBe('Silicon build and bring-up');
    });
    it('refuses a bad or repeated id', () => {
      const rows = (a: string, b: string) => `rows:\n  - start: 2026-01\n    phases: [{ name: A, id: ${a}, end: 2026-02 }, { name: B, id: ${b}, end: 2026-03 }]`;
      expect(() => parseTimeline(rows('x', 'x'), NOW)).toThrow(/already used/);
      expect(() => parseTimeline(rows('"1a"', 'y'), NOW)).toThrow(/short token/);
    });
    it('refuses both or neither of date and after, and an unknown phase', () => {
      expect(() => parseTimeline(src('{ name: M }'), NOW)).toThrow(/exactly one of "date" or "after"/);
      expect(() => parseTimeline(src('{ name: M, date: 2026-02, after: Build }'), NOW)).toThrow(/exactly one/);
      expect(() => parseTimeline(src('{ name: M, after: Nope }'), NOW)).toThrow(/Use an id or name: Build, Test/);
    });
  });
  describe('types', () => {
    const rows = (type: string) => `rows:\n  - start: 2026-01\n    type: ${type}\n    phases: [{ name: A, end: 2026-02 }, { name: B, end: 2026-03 }, { name: C, end: 2026-04 }]`;
    it('gives the phases of one type shades of one colour, darkest first', () => {
      const [a, b, c] = parseTimeline(`types: { hw: "#2e9e52" }\n${rows('hw')}`, NOW).rows[0]!.phases;
      expect(new Set([a!.fill, b!.fill, c!.fill]).size).toBe(3);
      const lum = (h: string) => parseInt(h.slice(1, 3), 16) + parseInt(h.slice(3, 5), 16) + parseInt(h.slice(5, 7), 16);
      expect(lum(a!.fill)).toBeLessThan(lum(b!.fill));
      expect(lum(b!.fill)).toBeLessThan(lum(c!.fill));
    });
    it('ramps between two colours, and keeps one name one colour across rows', () => {
      const t = parseTimeline(`types: { sw: ["#f00", "#0000ff"] }\n${rows('sw')}\n  - start: 2026-01\n    phases: [{ name: C, end: 2026-02, type: sw }]`, NOW);
      expect(t.rows[0]!.phases[0]!.fill).toBe('#ff0000');
      expect(t.rows[0]!.phases[2]!.fill).toBe('#0000ff');
      expect(t.rows[1]!.phases[0]!.fill).toBe('#0000ff');
    });
    it('gives each type its own colour by default, and lets a phase override type and colour', () => {
      const t = parseTimeline('rows:\n  - start: 2026-01\n    type: x\n    phases: [{ name: A, end: 2026-02 }, { name: B, end: 2026-03, type: y }, { name: C, end: 2026-04, color: "#abc" }]', NOW);
      const [a, b, c] = t.rows[0]!.phases;
      expect(a!.fill).not.toBe(b!.fill);
      expect(c!.fill).toBe('#aabbcc');
    });
    it('lists the types in the legend, and only the untyped phases by name', () => {
      const t = parseTimeline('rows:\n  - start: 2026-01\n    type: hw\n    phases: [{ name: A, end: 2026-02 }, { name: B, end: 2026-03 }]\n  - start: 2026-01\n    phases: [{ name: Admin, end: 2026-02 }]', NOW);
      expect(layout(t).legend.map(l => l.text)).toEqual(['hw', 'Admin']);
    });
    it('refuses a colour it does not know', () => {
      expect(() => parseTimeline(`types: { hw: chartreuse }\n${rows('hw')}`, NOW)).toThrow(/not a colour/);
      expect(() => parseTimeline(`types: { hw: [red, green, blue] }\n${rows('hw')}`, NOW)).toThrow(/one colour, or two/);
    });
  });
  const bad: Array<[string, string, RegExp]> = [
    ['no rows', 'title: x', /needs "rows"/],
    ['unknown key', 'rows:\n  - label: a\n    phasez: []', /Unknown key "phasez"/],
    ['end before start', 'rows:\n  - start: 2026-05\n    phases: [{ name: A, end: 2026-02 }]', /ends before it starts/],
    ['no start', 'rows:\n  - phases: [{ name: A, end: 2026-02 }]', /needs a start/],
    ['both end and duration', 'rows:\n  - start: 2026-01\n    phases: [{ name: A, end: 2026-02, duration: 2w }]', /exactly one/],
    ['bad date', 'rows:\n  - start: soon\n    phases: []', /not a date/],
    ['bad margin', 'rows:\n  - start: 2026-01\n    phases: [{ name: A, end: 2026-02, margin: lots }]', /not a margin/],
    ['bad symbol', 'rows:\n  - milestones: [{ name: A, date: 2026-01-01, symbol: heart }]', /one of: diamond/],
    ['bad unit', 'axis: { unit: fortnight }\nrows:\n  - milestones: [{ name: A, date: 2026-01-01 }]', /axis\.unit must be one of/],
    ['bad colour', 'rows:\n  - start: 2026-01\n    phases: [{ name: A, end: 2026-02, color: 9 }]', /not a colour/],
    ['alias', 'a: &x [1]\nrows: *x', /aliases/],
    ['broken YAML', 'rows: [\n', /./],
    ['not a mapping', '- a\n- b', /set of settings/],
    ['too many rows', `rows:\n${'  - label: r\n'.repeat(41)}`, /at most 40 rows/],
    ['reversed range', 'range: 2027 .. 2026\nrows:\n  - label: r', /ends before/],
  ];
  for (const [name, src, re] of bad) {
    it(`refuses ${name}`, () => { expect(() => parseTimeline(src, NOW)).toThrow(TimelineError); expect(() => parseTimeline(src, NOW)).toThrow(re); });
  }
  it('reports the line of a YAML syntax error', () => {
    try { parseTimeline('title: ok\nrows: [\n  - a: b: c\n', NOW); expect.unreachable(); } catch (e) { expect((e as TimelineError).line).toBeGreaterThan(0); }
  });
});

describe('today', () => {
  afterEach(() => vi.useRealTimers());
  it('is the date on the local calendar, whatever time zone that is', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 15, 23, 45));      // 23:45 on 15 June where this runs
    expect(todayDay()).toBe(toDay(2026, 6, 15));
    vi.setSystemTime(new Date(2026, 5, 16, 0, 5));
    expect(todayDay()).toBe(toDay(2026, 6, 16));
  });
});

describe('the axis', () => {
  const axisOf = (axis: string, extra = '') => layout(parseTimeline(`${axis}\nrows:\n  - start: 2026-01-01\n    phases: [{ name: A, end: 2027-06-30 }]\n${extra}`, NOW));
  const labelsOf = (s: ReturnType<typeof layout>, tier: number) => s.tiers[tier]!.cells.map(c => c.label);

  it('chooses months under years for a year and a half', () => {
    const s = axisOf('');
    expect(s.tiers).toHaveLength(2);
    expect(labelsOf(s, 0).filter(Boolean)).toEqual(expect.arrayContaining(['2026', '2027']));
    expect(labelsOf(s, 1)).toContain('Jan');
  });
  it('honours quarters, and a single tier', () => {
    const s = axisOf('axis: { unit: quarter, labels: [quarter] }');
    expect(s.tiers).toHaveLength(1);
    expect(labelsOf(s, 0).filter(Boolean)[0]).toBe('Q1');
  });
  it('shows weeks over months, numbered the ISO way', () => {
    const s = layout(parseTimeline('axis: { labels: [week, month] }\nrows:\n  - start: 2026-01-05\n    phases: [{ name: A, end: 2026-03-01 }]', NOW));
    expect(labelsOf(s, 1).filter(Boolean)[0]).toBe('W2');
    expect(labelsOf(s, 0).filter(Boolean)).toEqual(expect.arrayContaining(['Jan', 'Feb']));
  });
  it('uses the long format when it fits, and drops to shorter ones when it does not', () => {
    const wide = axisOf('axis: { unit: quarter, labels: [quarter], format: long }');
    expect(labelsOf(wide, 0).filter(Boolean)[0]).toBe('Q1 2026');
    const narrow = axisOf('axis: { unit: month, labels: [month], format: long }');
    expect(labelsOf(narrow, 0).every(l => l === null || l.length <= 9)).toBe(true);
  });
  it('accepts plural and capitalised units', () => {
    expect(axisOf('axis: { unit: Months, labels: [months, years] }').tiers).toHaveLength(2);
  });
  it('picks a coarser unit by itself for a long range', () => {
    const s = layout(parseTimeline('rows:\n  - start: 2021-01\n    phases: [{ name: A, end: 2025-12 }]', NOW));
    expect(labelsOf(s, 1).filter(Boolean)).toContain('Q1');
  });
  it('refuses an axis that would be unreadably dense', () => {
    expect(() => axisOf('axis: { unit: day }')).toThrow(/coarser unit/);
  });
  it('can hide the grid', () => {
    expect(axisOf('axis: { gridlines: none }').gridMode).toBe('none');
  });
});

describe('margins and the axis', () => {
  it('include an early margin that reaches before a phase starts', () => {
    // The phase starts in February, but its end may be three months early: December.
    const src = 'axis: { unit: month, labels: [month] }\nrows:\n  - phases: [{ name: A, start: 2026-02-01, end: 2026-03-01, margin: 3m }]\n';
    const labels = layout(parseTimeline(src, NOW)).tiers[0]!.cells.map(c => c.label);
    expect(labels[0]).toBe('Dec');
    expect(labels.at(-1)).toBe('May');                         // and the late side reaches June 1: May is the last whole month
    expect(fromDay(parseTimeline(src, NOW).rows[0]!.phases[0]!.lo)).toEqual({ y: 2025, m: 12, d: 1 });
  });
  it('include a late margin, and a milestone margin, as before', () => {
    const s = layout(parseTimeline('rows:\n  - phases: [{ name: A, start: 2026-02-01, end: 2026-03-01, margin: 3m }]\n    milestones: [{ name: M, date: 2026-02-10, margin: 2m }]', NOW));
    expect(s.rows[0]!.phases[0]!.tint!.x1).toBeLessThan(s.plotX1 + 0.01);
    expect(s.rows[0]!.milestones[0]!.whisker!.x0).toBeGreaterThan(s.plotX0 - 0.01);
  });
});

describe('ids', () => {
  const doc = (id: string) => `id: ${id}\nrows:\n  - milestones: [{ name: a, date: 2026-01-01 }]`;
  it('cannot be only digits, because a number on the command line means a position', () => {
    for (const bad of ['2', '"007"', '2026']) expect(() => parseTimeline(doc(bad), NOW), bad).toThrow(/only digits/);
  });
  it('can contain digits', () => {
    expect(parseTimeline(doc('t2'), NOW).id).toBe('t2');
    expect(parseTimeline(doc('2026-plan'), NOW).id).toBe('2026-plan');
  });
});

describe('layout', () => {
  it('stacks colliding milestone labels in levels instead of overlapping them', () => {
    const s = layout(parseTimeline('rows:\n  - milestones:\n      - { name: Alpha release, date: 2026-01-01 }\n      - { name: Beta release, date: 2026-01-03 }\n      - { name: Gamma release, date: 2026-01-05 }\n      - { name: Far away, date: 2026-12-01 }', NOW));
    const ys = s.rows[0]!.milestones.map(m => m.labelY);
    expect(new Set(ys.slice(0, 3)).size).toBe(3);
    expect(s.rows[0]!.track).toBe(true);
  });
  it('keeps labels inside the picture', () => {
    const s = layout(parseTimeline('rows:\n  - milestones:\n      - { name: A very long milestone name at the very end, date: 2026-12-31 }\n      - { name: Start, date: 2026-01-01 }', NOW));
    for (const m of s.rows[0]!.milestones) expect(m.labelX).toBeGreaterThanOrEqual(4);
    expect(Math.max(...s.rows[0]!.milestones.map(m => m.labelX))).toBeLessThan(s.width);
  });
  it('leaves out what falls outside an explicit range', () => {
    const s = layout(parseTimeline('range: 2026-01 .. 2026-06\nrows:\n  - milestones:\n      - { name: In, date: 2026-03-01 }\n      - { name: Out, date: 2027-03-01 }', NOW));
    expect(s.rows[0]!.milestones.map(m => m.name)).toEqual(['In']);
  });
  it('lists each phase once in the legend, with the milestone and uncertainty keys when used', () => {
    const s = layout(parseTimeline(CHIP, NOW));
    expect(s.legend.map(l => l.text)).toEqual(['Development', 'Manufacture', 'Packaging', 'Milestone', 'Date uncertainty']);
  });
  it('marks today only when it is in range', () => {
    expect(layout(parseTimeline(CHIP, NOW)).today).not.toBeNull();
    expect(layout(parseTimeline(CHIP, toDay(2030, 1, 1))).today).toBeNull();
  });
});

const md = (src: string, problems?: CheckProblem[]) => {
  const ctx = newContext('r', '/nonexistent', 'docs/a.md');
  if (problems) { ctx.problems = problems; ctx.lineNumbers = true; }
  return renderDocument('markdown', src, ctx);
};
const ad = (src: string) => renderDocument('asciidoc', src, newContext('r', '/nonexistent', 'docs/a.adoc'));

describe('the list of timelines kept while a document renders', () => {
  it('has an entry at the number the drawing carries, for good and broken blocks alike', async () => {
    const good = 'rows:\n  - milestones: [{ name: a, date: 2026-01-01 }]\n';
    const ctx = newContext('r', '/nonexistent', 'docs/a.md');
    ctx.timelines = [];
    const fence = (b: string) => `\`\`\`timeline\n${b}\`\`\`\n`;
    const { html } = await renderDocument('markdown', `${fence(BROKEN_BLOCK)}\ntext\n\n${fence(good)}\n${fence('title: other\nid: o\nrows:\n  - milestones: [{ name: b, date: 2026-02-01 }]\n')}\n${fence('rows: nope')}`, ctx);
    expect(ctx.timelines).toHaveLength(4);
    expect(ctx.timelines.map(t => !!t.error)).toEqual([true, false, false, true]);
    for (const m of html.matchAll(/data-timeline="(\d+)" data-timeline-key="([0-9a-f]{12})"/g)) {
      expect(ctx.timelines[Number(m[1])]!.key).toBe(m[2]);
      expect(ctx.timelines[Number(m[1])]!.error).toBeUndefined();
    }
    expect([...html.matchAll(/data-timeline="(\d+)"/g)].map(m => m[1])).toEqual(['1', '2']);   // numbered by place, errors included
    expect(ctx.timelines[2]).toMatchObject({ id: 'o', title: 'other' });
  });
});

const BROKEN_BLOCK = 'rows:\n  - phasez: []\n';

describe('in PDF', () => {
  it('keeps a timeline on one page', () => {
    expect(readFileSync(new URL('../pdf-style/official.css', import.meta.url), 'utf8')).toMatch(/\.timeline\s*\{[^}]*break-inside:\s*avoid/);
  });
});

describe('in documents', () => {
  const fence = (body: string) => `# T\n\n\`\`\`timeline\n${body}\n\`\`\`\n`;

  it('draws a Markdown block as an SVG with a transparent background', async () => {
    const { html } = await md(fence(CHIP));
    expect(html).toMatch(/<div class="timeline" data-timeline="0" data-timeline-key="[0-9a-f]{12}"><svg/);
    expect(html).toContain('viewBox="0 0 960');
    expect(html).toContain('Tape-out');
    expect(html).toContain('clip-path="url(#tl');
    expect(html).toContain('patternTransform="rotate(45)"'.replace('patternTransform', 'patternTransform'));
    expect(html).not.toMatch(/<rect(?![^>]*class="tl-(?:seg|tint)")[^>]*fill="(?!url)/);          // no painted background anywhere
    expect(html).not.toContain('<pre');
  });
  it('draws an AsciiDoc [source,timeline] block the same way', async () => {
    const { html } = await ad(`= T\n\n[source,timeline]\n----\n${CHIP}\n----\n`);
    expect(html).toContain('<svg');
    expect(html).toContain('Tape-out');
  });
  it('draws a flag with a pole that shows on any background, and a pennant', async () => {
    const { html } = await md(fence('rows:\n  - milestones: [{ name: Go, date: 2026-03-01, symbol: flag }]'));
    expect(html).toMatch(/<line class="tl-pole-halo"[^>]*><\/line><line class="tl-pole"[^>]*><\/line><polygon class="tl-ms"/);
  });
  it('gives the SVG tooltips and a text summary', async () => {
    const { html } = await md(fence(CHIP));
    expect(html).toMatch(/<title>Tape-out: 30 Sep 2026 \(between 23 Sep 2026 and 7 Oct 2026\)<\/title>/);
    expect(html).toContain('<desc>');
    expect(html).toContain('aria-label="Chip X programme"');
  });
  it('shows a mistake above the source, and does not break the page', async () => {
    const { html } = await md(`${fence('rows:\n  - phasez: []')}\nAfter.\n`);
    expect(html).toContain('Timeline error: Unknown key');
    expect(html).toContain('class="timeline-failed"');
    expect(html).toContain('<p>After.</p>');
  });
  it('reports mistakes to `lore check`, at the line they are on', async () => {
    const problems: CheckProblem[] = [];
    await md(fence('rows:\n  - phasez: []'), problems);
    expect(problems).toEqual([expect.objectContaining({ severity: 'error', kind: 'timeline', message: expect.stringContaining('phasez') })]);
    const broken: CheckProblem[] = [];
    await md(fence('title: ok\nrows: [\n  - a: b: c'), broken);
    expect(broken[0]!.line).toBeGreaterThan(4);
  });
  it('keeps ids apart even when the same block is on the page twice', async () => {
    const block = fence('rows:\n  - phases: [{ name: A, start: 2026-01, end: 2026-03, margin: 1w }]');
    const { html } = await md(`${block}\n${block}`);
    const tree = unified().use(rehypeParse, { fragment: true }).parse(html);
    const ids: string[] = [];
    visit(tree, 'element', (e: any) => { if (e.properties.id) ids.push(String(e.properties.id)); });
    expect(ids.length).toBeGreaterThanOrEqual(4);              // a pattern and a clip path in each
    expect(new Set(ids).size).toBe(ids.length);
    // and each drawing refers only to its own
    const refs = [...html.matchAll(/url\(#([^)]+)\)/g)].map(m => m[1]);
    for (const r of refs) expect(ids).toContain(r);
  });
  it('gives two drawings of different text different ids, so their patterns do not clash', async () => {
    const { html } = await md(`${fence('rows:\n  - label: a\n    milestones: [{ name: One, date: 2026-01-01 }]')}\n${fence('rows:\n  - label: b\n    milestones: [{ name: Two, date: 2026-01-01 }]')}`);
    const ids = [...html.matchAll(/id="(tl[0-9a-f]+-\d+-hatch)"/g)].map(m => m[1]);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });
  it('treats text from the document as text, never markup', async () => {
    const evil = '"><script>alert(1)</script><img src=x onerror=alert(1)>';
    const { html } = await md(fence(`title: ${JSON.stringify(evil)}\nrows:\n  - label: ${JSON.stringify(evil)}\n    start: 2026-01\n    phases: [{ name: ${JSON.stringify(evil)}, end: 2026-03 }]\n    milestones: [{ name: ${JSON.stringify(evil)}, date: 2026-02-01 }]`));
    // Parse what the browser would parse: the payload must be text and attribute values, never elements or handlers.
    const tree = unified().use(rehypeParse, { fragment: true }).parse(html);
    const tags = new Set<string>(); const handlers: string[] = [];
    visit(tree, 'element', (e: any) => { tags.add(e.tagName); for (const k of Object.keys(e.properties)) if (/^on/i.test(k)) handlers.push(k); });
    expect(tags.has('script')).toBe(false);
    expect(tags.has('img')).toBe(false);
    expect(handlers).toEqual([]);
    expect(html).toContain('&#x3C;script>');
  });
});

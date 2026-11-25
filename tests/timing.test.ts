import { describe, expect, it } from 'vitest';
import { TimingError, parseTiming, waveTokens } from '../src/shared/timing/spec.ts';

const ok = (src: string) => parseTiming(src);
const bad = (src: string) => { try { parseTiming(src); } catch (e) { return e as TimingError; } throw new Error('expected an error'); };

describe('timing waves', () => {
  it('splits entries, keeping a bus label with spaces together', () => {
    expect(waveTokens('0 1 [ADDR 1] . x')).toEqual(['0', '1', '[ADDR 1]', '.', 'x']);
  });
  it('reads levels, buses, holds and breaks, and fills the width', () => {
    const t = ok(`
signals:
  - name: A
    wave: 0 1 . x z [ADDR] . | 0
  - name: B
    wave: 1
`);
    expect(t.ticks).toBe(9);
    const a = t.signals[0]!.ticks;
    expect(a.map(x => x.level)).toEqual(['0', '1', '1', 'x', 'z', 'bus', 'bus', 'bus', '0']);
    expect(a.map(x => x.fresh)).toEqual([true, true, false, true, true, true, false, false, true]);
    expect(a[7]).toMatchObject({ gap: true, label: 'ADDR' });
    expect(t.signals[1]!.ticks).toHaveLength(9);                       // the last value is held to the edge
    expect(t.signals[1]!.ticks.every(x => x.level === '1')).toBe(true);
  });
  it('takes bus labels from data, in order', () => {
    const t = ok('signals:\n  - { name: D, wave: "= . =", data: [A, B] }\n');
    expect(t.signals[0]!.ticks.filter(x => x.fresh).map(x => x.label)).toEqual(['A', 'B']);
    expect(bad('signals:\n  - { name: D, wave: "= =", data: [A] }\n').message).toMatch(/more "=" entries/);
    expect(bad('signals:\n  - { name: D, wave: "=", data: [A, B] }\n').message).toMatch(/2 labels/);
  });
  it('draws a clock as a pulse in every tick', () => {
    const t = ok('ticks: 4\nsignals:\n  - { name: CLK, clock: rising }\n  - { name: C2, wave: "p . . ." }\n');
    for (const s of t.signals) { expect(s.ticks.map(x => x.level)).toEqual(['p', 'p', 'p', 'p']); expect(s.ticks.every(x => x.fresh)).toBe(true); }
    expect(t.signals[0]!.clock).toBe(true);
  });
  it('says what is wrong with an entry', () => {
    expect(bad('signals:\n  - { name: A, wave: "101" }\n').message).toMatch(/Separate the ticks with spaces/);
    expect(bad('signals:\n  - { name: A, wave: ". 1" }\n').message).toMatch(/cannot start/);
    expect(bad('signals:\n  - { name: A, wave: "0 q" }\n').message).toMatch(/"q" is not a wave entry/);
    expect(bad('signals:\n  - { name: A, wave: "0 [A" }\n').message).toMatch(/closing/);
    expect(bad('signals:\n  - { name: A }\n').message).toMatch(/needs a "wave"/);
    expect(bad('signals:\n  - { name: A, clock: rising, wave: "0" }\n').message).toMatch(/clock/);
    expect(bad('signals:\n  - { name: A, clock: rising }\n').message).toMatch(/ticks/);
    expect(bad('ticks: 2\nsignals:\n  - { name: A, wave: "0 1 0" }\n').message).toMatch(/more than ticks/);
  });
});

describe('timing structure', () => {
  it('flattens groups', () => {
    const t = ok('signals:\n  - { name: A, wave: "0" }\n  - group: Bus\n    signals:\n      - { name: B, wave: "1" }\n      - { name: C, wave: "1" }\n');
    expect(t.groups).toEqual([{ name: 'Bus', first: 1, last: 2 }]);
    expect(t.signals.map(s => s.group)).toEqual([null, 0, 0]);
  });
  it('gives each type a colour, keeps chosen ones, and lets a signal choose its own', () => {
    const t = ok(`
signals:
  - { name: A, wave: "0", type: control }
  - { name: B, wave: "0", type: data }
  - { name: C, wave: "0", type: data, color: "#0A8" }
style:
  colors: { control: peach }
`);
    expect(t.types).toEqual([{ name: 'control', paint: { palette: 2 } }, { name: 'data', paint: { palette: 0 } }]);
    expect(t.signals.map(s => s.paint)).toEqual([{ palette: 2 }, { palette: 0 }, { hex: '#00aa88' }]);
    expect(bad('signals:\n  - { name: A, wave: "0" }\nstyle:\n  colors: { nope: sky }\n').message).toMatch(/no signal has that type/);
  });
  it('reads style settings and refuses odd ones', () => {
    expect(ok('signals:\n  - { name: A, wave: "0" }\nstyle: { palette: vivid, slope: 0, line-width: 2 }\n').style).toMatchObject({ palette: 'vivid', slope: 0, lineWidth: 2 });
    expect(bad('signals:\n  - { name: A, wave: "0" }\nstyle: { slope: 2 }\n').message).toMatch(/slope/);
    expect(bad('signals:\n  - { name: A, wave: "0" }\nstyle: { palete: vivid }\n').message).toMatch(/Unknown key "palete"/);
  });
  it('finds the line of a mistake', () => {
    const e = bad('title: T\nsignals:\n  - name: A\n    wave: "0"\n  - name: B\n    wave: "0 q"\n');
    expect(e.line).toBe(6);
  });
  it('refuses unknown keys, aliases and absurd sizes', () => {
    expect(bad('signals:\n  - { name: A, wave: "0" }\nnope: 1\n').message).toMatch(/Unknown key "nope"/);
    expect(bad('a: &x 1\nsignals:\n  - { name: A, wave: "0" }\nb: *x\n').message).toMatch(/alias/i);
    expect(bad('ticks: 5000\nsignals:\n  - { name: A, wave: "0" }\n').message).toMatch(/ticks/);
    expect(bad('signals: []\n').message).toMatch(/at least one signal/);
  });
});

describe('timing arrows', () => {
  const base = 'signals:\n  - { name: PSEL, wave: "0 1 . 0" }\n  - { name: PENABLE, id: pe, wave: "0 0 1 0" }\n';
  it('reads the short form and the long form', () => {
    const t = ok(`${base}arrows:\n  - "PSEL@1 -> pe@2: setup"\n  - { from: PSEL@1.5, to: PSEL@3, kind: "<->", text: tHOLD }\n  - PSEL@0 ~> pe@1\n  - PSEL@0 - pe@1\n`);
    expect(t.arrows).toEqual([
      { from: { signal: 0, tick: 1 }, to: { signal: 1, tick: 2 }, kind: '->', text: 'setup', place: 'inline' },
      { from: { signal: 0, tick: 1.5 }, to: { signal: 0, tick: 3 }, kind: '<->', text: 'tHOLD', place: 'inline' },
      { from: { signal: 0, tick: 0 }, to: { signal: 1, tick: 1 }, kind: '~>', text: '', place: 'inline' },
      { from: { signal: 0, tick: 0 }, to: { signal: 1, tick: 1 }, kind: '-', text: '', place: 'inline' },
    ]);
  });
  it('says what is wrong', () => {
    expect(bad(`${base}arrows:\n  - "PSEL 1 -> pe@2"\n`).message).toMatch(/not an arrow/);
    expect(bad(`${base}arrows:\n  - "NOPE@1 -> pe@2"\n`).message).toMatch(/no signal "NOPE"/);
    expect(bad(`${base}arrows:\n  - "PSEL@9 -> pe@2"\n`).message).toMatch(/past the end/);
    expect(bad('signals:\n  - { name: A, wave: "0 1" }\n  - { name: A, wave: "0 1" }\narrows:\n  - "A@0 -> A@1"\n').message).toMatch(/more than one signal/);
    expect(bad(`${base}arrows:\n  - { from: PSEL@1 }\n`).message).toMatch(/"from" and "to"/);
  });
});

describe('timing style', () => {
  const one = 'signals:\n  - { name: A, wave: "0" }\n';
  it('reads widths, text size, font and weight', () => {
    expect(ok(`${one}style: { arrow-width: 2, grid-width: 1.5, font-size: 14, font: "Inter, sans-serif", font-weight: bold }\n`).style)
      .toMatchObject({ arrowWidth: 2, gridWidth: 1.5, fontSize: 14, font: 'Inter, sans-serif', fontWeight: 700 });
    expect(ok(one).style).toMatchObject({ arrowWidth: 1.2, gridWidth: 1, fontSize: 12, font: null, fontWeight: 500 });
  });
  it('refuses out-of-range values and a font that could carry CSS', () => {
    expect(bad(`${one}style: { font-size: 40 }\n`).message).toMatch(/font-size/);
    expect(bad(`${one}style: { arrow-width: 0 }\n`).message).toMatch(/arrow-width/);
    expect(bad(`${one}style: { font-weight: 550 }\n`).message).toMatch(/font-weight/);
    for (const f of ['x; color: red', 'a} b{', 'url(evil)', 'a\\\\b', '<b>']) expect(bad(`${one}style: { font: "${f}" }\n`).message, f).toMatch(/style\.font/);
  });
});

describe('timing labels with brackets', () => {
  it('keeps a label with brackets inside it whole, and reads a labelled high-Z', () => {
    expect(waveTokens('0 [D0[3:0]] z[released (Z)] [A B]')).toEqual(['0', '[D0[3:0]]', 'z[released (Z)]', '[A B]']);
    const t = ok('signals:\n  - { name: A, wave: "[D0[3:0]] z[idle] . [x]" }\n');
    expect(t.signals[0]!.ticks.map(x => [x.level, x.label])).toEqual([['bus', 'D0[3:0]'], ['z', 'idle'], ['z', 'idle'], ['bus', 'x']]);
  });
});

describe('timing regions, marks and legend', () => {
  const base = 'signals:\n  - { name: clk, clock: rising }\n  - { name: D, wave: "0 1 0 1" }\n';
  it('reads regions in both forms, giving each the next colour in turn', () => {
    const t = ok(`${base}regions:\n  - "0..1: SETUP"\n  - { from: 1, to: 2.5, text: GO, color: rose }\n  - 2..4\n`);
    expect(t.regions).toEqual([
      { from: 0, to: 1, text: 'SETUP', paint: { palette: 5 } },
      { from: 1, to: 2.5, text: 'GO', paint: { palette: 3 } },
      { from: 2, to: 4, text: '', paint: { palette: 1 } },
    ]);
    expect(bad(`${base}regions:\n  - "3..1"\n`).message).toMatch(/ends before/);
    expect(bad(`${base}regions:\n  - "0..9"\n`).message).toMatch(/from 0 to 4/);
    expect(bad(`${base}regions:\n  - nope\n`).message).toMatch(/not a region/);
  });
  it('reads marks and a legend', () => {
    const t = ok(`${base}marks:\n  - clk@1\n  - { at: D@2, color: mint }\nlegend:\n  - plain note\n  - { mark: true, text: edge }\n  - { region: sky, text: span }\n`);
    expect(t.marks).toEqual([{ at: { signal: 0, tick: 1 }, paint: { palette: 2 } }, { at: { signal: 1, tick: 2 }, paint: { palette: 1 } }]);
    expect(t.legend.map(l => [l.text, l.swatch?.kind ?? null])).toEqual([['plain note', null], ['edge', 'mark'], ['span', 'region']]);
    expect(bad(`${base}legend:\n  - { text: x, mark: true, region: sky }\n`).message).toMatch(/not both/);
    expect(bad(`${base}marks:\n  - nope@1\n`).message).toMatch(/no signal "nope"/);
  });
  it('lets only a measure go at the bottom', () => {
    expect(ok(`${base}arrows:\n  - { from: D@1, to: D@2, kind: "<->", place: bottom }\n`).arrows[0]!.place).toBe('bottom');
    expect(bad(`${base}arrows:\n  - { from: D@1, to: D@2, place: bottom }\n`).message).toMatch(/only a measure/);
  });
});

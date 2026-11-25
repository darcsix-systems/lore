import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { toHtml } from 'hast-util-to-html';
import { parseLogic, type LogicError } from '../src/shared/logic/spec.ts';
import { pinsOf } from '../src/shared/logic/pins.ts';
import { KINDS, KEYS } from '../src/shared/logic/vocab.ts';
import { drawLogic } from '../src/server/render/logic/draw.ts';
import { standaloneLogic, logicFileName } from '../src/server/render/logic/standalone.ts';
import { exportTimeline, listTimelines } from '../src/server/timelines.ts';
import { newContext, renderDocument } from '../src/server/render/index.ts';
import { makeFixture, type Fixture } from './helpers.ts';

const ok = (src: string) => parseLogic(src);
const bad = (src: string) => { try { parseLogic(src); } catch (e) { return e as LogicError; } throw new Error('expected an error'); };
const draw = (src: string) => toHtml(drawLogic(parseLogic(src), 'T'), { space: 'svg' });

const CIRCUIT = `title: Select
parts:
  - { kind: input, name: a, width: 8 }
  - { kind: input, name: b, width: 8 }
  - { kind: input, name: sel }
  - { kind: input, name: clk }
  - { kind: mux, name: m, width: 8 }
  - { kind: dff, name: acc, width: 8, reset: true }
  - { kind: and, name: g, inputs: 3 }
  - { kind: output, name: q, width: 8 }
wires:
  - a -> m.d0
  - b -> m.d1
  - sel -> m.s
  - m -> acc.d
  - clk -> acc.clk
  - acc -> q
  - sel -> g
  - clk -> g
`;

describe('the pins of each kind of part', () => {
  it('has every kind, with the pins its help says', () => {
    for (const k of KINDS) expect(() => pinsOf({ kind: k }), k).not.toThrow();
    expect(pinsOf({ kind: 'and', inputs: 3 }).map(p => p.name)).toEqual(['a', 'b', 'c', 'y']);
    expect(pinsOf({ kind: 'mux', inputs: 4 }).map(p => p.name)).toEqual(['d0', 'd1', 'd2', 'd3', 's', 'y']);
    expect(pinsOf({ kind: 'demux', outputs: 3 }).map(p => p.name)).toEqual(['a', 's', 'y0', 'y1', 'y2']);
    expect(pinsOf({ kind: 'dff', reset: true, enable: true, qn: true }).map(p => p.name)).toEqual(['d', 'en', 'clk', 'rst', 'q', 'qn']);
    expect(pinsOf({ kind: 'fifo' }).filter(p => p.dir === 'out').map(p => p.name)).toEqual(['dout', 'full', 'empty']);
    expect(pinsOf({ kind: 'alu', flags: true }).map(p => p.name)).toEqual(['a', 'b', 'op', 'y', 'zero', 'carry']);
    expect(pinsOf({ kind: 'port', dir: 'out' })).toEqual([{ name: 'in', side: 'left', dir: 'in', clock: false }]);
    expect(pinsOf({ kind: 'block', inputs: ['x'], outputs: ['y'], top: ['t'], bottom: ['b'] }).map(p => [p.name, p.side])).toEqual([['x', 'left'], ['t', 'top'], ['y', 'right'], ['b', 'bottom']]);
    expect(pinsOf({ kind: 'dff' }).find(p => p.name === 'clk')!.clock).toBe(true);
  });
});

describe('reading a logic diagram', () => {
  it('takes parts, pins and wires, and fills in the pin a wire does not name', () => {
    const g = ok(CIRCUIT);
    expect(g.parts.map(p => p.id)).toEqual(['a', 'b', 'sel', 'clk', 'm', 'acc', 'g', 'q']);
    expect(g.wires.map(w => `${w.from.part}.${w.from.pin}>${w.to.part}.${w.to.pin}`)).toEqual(['a.out>m.d0', 'b.out>m.d1', 'sel.out>m.s', 'm.y>acc.d', 'clk.out>acc.clk', 'acc.q>q.in', 'sel.out>g.a', 'clk.out>g.b']);
    expect(g.wires[0]!.width).toBe(8);
    expect(g.wires[2]!.width).toBe(1);
    expect(g.parts.find(p => p.id === 'g')!.swappable).toBe(true);
  });
  it('reads a wire written without quotes, with several targets and a label', () => {
    const g = ok('parts:\n  - { kind: input, name: a }\n  - { kind: not, name: n1 }\n  - { kind: buf, name: b1 }\nwires:\n  - a -> n1, b1: shared\n');
    expect(g.wires.map(w => [w.to.part, w.label])).toEqual([['n1', 'shared'], ['b1', '']]);
    expect(ok('parts:\n  - { kind: input, name: a }\n  - { kind: not, name: n1 }\nwires:\n  - { from: a, to: n1, label: x, width: 4, color: rose }\n').wires[0]).toMatchObject({ width: 4, label: 'x' });
  });
  it('makes a status flag one bit wide, whatever the data beside it', () => {
    const g = ok('parts:\n  - { kind: alu, name: u, width: 8, flags: true }\n  - { kind: output, name: z }\nwires:\n  - u.zero -> z\n');
    expect(g.wires[0]!.width).toBe(1);
  });
  it('refuses what cannot be wired, naming the pins and saying where', () => {
    const base = 'parts:\n  - { kind: input, name: a }\n  - { kind: and, name: g }\n  - { kind: input, name: b }\n';
    expect(bad(base + 'wires:\n  - a -> g.zz\n').message).toMatch(/no input pin "zz". Its inputs: a, b/);
    expect(bad(base + 'wires:\n  - a -> g.y\n').message).toMatch(/\(that is an output\)/);
    expect(bad(base + 'wires:\n  - g.a -> g.b\n').message).toMatch(/no output pin "a" .*that is an input/);
    const twice = bad(base + 'wires:\n  - a -> g.a\n  - b -> g.a\n');
    expect(twice.message).toMatch(/already driven by a\.out/);
    expect(twice.path).toEqual(['wires', 1, 'to']);
    expect(bad(base + 'wires:\n  - a -> g\n  - b -> g\n  - a -> g\n').message).toMatch(/3 wires waiting for an input but only 2 free/);
    expect(bad('parts:\n  - { kind: alu, name: u, flags: true }\n  - { kind: input, name: z }\nwires:\n  - u -> z\n').message).toMatch(/more than one output: say which \(y, zero, carry\)/);
    expect(bad(base + 'wires:\n  - nowhere -> g\n').message).toMatch(/there is no part "nowhere"/);
    expect(bad(base + 'wires:\n  - a to g\n').message).toMatch(/is not a wire/);
  });
  it('refuses settings that do not belong to a kind', () => {
    expect(bad('parts:\n  - { kind: dff, name: r, inputs: 3 }\n').message).toMatch(/fixed pins/);
    expect(bad('parts:\n  - { kind: and, name: r, reset: true }\n').message).toMatch(/reset is for dff/);
    expect(bad('parts:\n  - { kind: and, name: r, dir: in }\n').message).toMatch(/dir is for a port/);
    expect(bad('parts:\n  - { kind: and, inputs: 9 }\n').message).toMatch(/inputs/);
    expect(bad('parts:\n  - { kind: wizard }\n').message).toMatch(/must be one of/);
    expect(bad('parts:\n  - { name: x }\n').message).toMatch(/needs a "kind"/);
    expect(bad('parts:\n  - { kind: module, name: m }\n').message).toMatch(/needs "contains"/);
    expect(bad('parts:\n  - { kind: and, name: a, contains: [b] }\n').message).toMatch(/contains is for a module/);
    expect(bad('parts:\n  - { kind: input, name: a }\nnope: 1\n').message).toMatch(/Unknown key "nope"/);
  });
  it('knows its words', () => {
    expect(KEYS.part.map(k => k.word)).toEqual(expect.arrayContaining(['kind', 'inputs', 'contains']));
  });
  it('warns about an input nothing drives', () => {
    expect(ok('parts:\n  - { kind: and, name: g }\n').warnings.join()).toMatch(/not connected: g\.a, g\.b/);
    expect(ok('parts:\n  - { kind: block, name: B, inputs: [x] }\n').warnings).toEqual([]);
  });
  it('lets modules hold parts, and refuses a part in two, or a module in itself', () => {
    const g = ok('parts:\n  - { kind: input, name: a }\n  - { kind: not, name: n1 }\n  - { kind: module, name: M, contains: [n1] }\nwires:\n  - a -> n1\n');
    expect(g.parts.find(p => p.id === 'n1')!.parent).toBe('m');
    expect(bad('parts:\n  - { kind: not, name: x }\n  - { kind: module, name: A, contains: [x] }\n  - { kind: module, name: B, contains: [x] }\n').message).toMatch(/already inside another module/);
    expect(bad('parts:\n  - { kind: module, name: A, contains: [B] }\n  - { kind: module, name: B, contains: [A] }\n').message).toMatch(/inside itself/);
    expect(bad('parts:\n  - { kind: input, name: a }\n  - { kind: not, name: n1 }\n  - { kind: module, name: M, contains: [n1] }\nwires:\n  - a -> M\n').message).toMatch(/module frame/);
  });
});

describe('drawing a logic diagram', () => {
  it('draws every kind of part, with the right shapes, and no NaN', () => {
    const kinds = KINDS.filter(k => k !== 'module');
    const src = `parts:\n${kinds.map(k => `  - { kind: ${k}, name: p_${k}${k === 'block' ? ', inputs: [x, y], outputs: [z], top: [t], bottom: [b]' : ''} }`).join('\n')}\n`;
    const svg = draw(src);
    expect(svg).not.toMatch(/NaN|undefined/);
    expect((svg.match(/class="lg-part/g) ?? []).length).toBe(kinds.length);
    expect((svg.match(/class="lg-bubble"/g) ?? []).length).toBe(4);       // nand, nor, xnor, not
  });
  it('puts inputs at the left and outputs at the right, signals running left to right', () => {
    const svg = draw(CIRCUIT);
    const x = (name: string) => Number(svg.match(new RegExp(`translate\\(([\\d.]+) [\\d.]+\\)"[^>]*><title>${name} `))![1]);
    expect(x('a') + 40).toBeGreaterThan(x('clk'));
    expect(x('a')).toBeLessThan(x('m'));
    expect(x('m')).toBeLessThan(x('acc'));
    expect(x('acc')).toBeLessThan(x('q'));
  });
  it('draws a bus thicker, with its width marked, and a dot where a net branches', () => {
    const svg = draw(CIRCUIT);
    expect(svg).toContain('lg-bus');
    expect(svg).toMatch(/class="lg-width"[^>]*>8</);
    expect(svg).toContain('lg-dot');                                       // sel and clk each go to two parts
  });
  it('keeps the wires of a gate from crossing by giving it its inputs in the order of its sources', () => {
    const wires = (order: string) => `parts:\n  - { kind: input, name: p }\n  - { kind: input, name: q }\n  - { kind: and, name: g }\nwires:\n${order}`;
    const a = draw(wires('  - p -> g\n  - q -> g\n')), b = draw(wires('  - q -> g\n  - p -> g\n'));
    // The wires reach the pins in the same order whichever way they were written.
    const ends = (svg: string) => [...svg.matchAll(/class="lg-wire"[^>]* d="([^"]+)"/g)].map(m => m[1]!.split('L').at(-1)).sort();
    expect(ends(a)).toEqual(ends(b));
  });
  it('does not send a wire round the long way when the short way is clear', () => {
    const svg = draw('parts:\n  - { kind: input, name: a, width: 8 }\n  - { kind: input, name: b, width: 8 }\n  - { kind: mux, name: m, width: 8 }\nwires:\n  - a -> m.d0\n  - b -> m.d1\n');
    for (const m of svg.matchAll(/class="lg-wire[^"]*"[^>]* d="([^"]+)"/g)) {
      const ys = [...m[1]!.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(p => Number(p[2]));
      const up = ys.filter((y, i) => i > 0 && y < ys[i - 1]!).length, down = ys.filter((y, i) => i > 0 && y > ys[i - 1]!).length;
      expect(up === 0 || down === 0, m[1]).toBe(true);           // goes one way, up or down: no detour and back
    }
  });
  it('stands each input level with the pins it feeds, so short wires do not jog', () => {
    const svg = draw('parts:\n  - { kind: input, name: a }\n  - { kind: input, name: b }\n  - { kind: not, name: n1 }\n  - { kind: not, name: n2 }\n  - { kind: output, name: x }\n  - { kind: output, name: y }\nwires:\n  - a -> n1\n  - b -> n2\n  - n1 -> x\n  - n2 -> y\n');
    const ys = [...svg.matchAll(/class="lg-wire"[^>]* d="([^"]+)"/g)].map(m => [...m[1]!.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map(p => p[2]));
    for (const y of ys) expect(new Set(y).size, y.join()).toBe(1);                // each wire is a straight line
  });
  it('draws module frames, labels and notes, and the style as attributes', () => {
    const svg = draw('style: { line-width: 3, wire-width: 2, font-size: 16, font: "Inter, sans-serif", scale: 1.5 }\nparts:\n  - { kind: input, name: a }\n  - { kind: buf, name: b1, note: [fast] }\n  - { kind: module, name: Core, contains: [b1] }\nwires:\n  - { from: a, to: b1, label: sig }\n');
    expect(svg).toContain('lg-frame-box'); expect(svg).toMatch(/lg-frame-name[^>]*>Core</);
    expect(svg).toMatch(/class="lg-label"[^>]*>sig</);
    expect(svg).toMatch(/<svg[^>]* font-size="16"/);
    expect(svg).toMatch(/class="lg-body" d="[^"]*" stroke-width="3"/);
    expect(svg).toMatch(/class="lg-wire" stroke-width="2"/);
  });
  it('takes every text as text, never as markup', () => {
    const svg = draw('parts:\n  - { kind: input, name: "<script>alert(1)</script>" }\n  - { kind: block, name: "<img src=x onerror=1>", inputs: ["<b>"] }\nwires:\n  - "<script>alert(1)</script> -> <img src=x onerror=1>.<b>"\n');
    expect(svg).not.toMatch(/<(script|img|b)[ >]/);
  });
  it('copes with feedback, a wire to itself and many parts', () => {
    const feedback = draw('parts:\n  - { kind: input, name: d }\n  - { kind: xor, name: x }\n  - { kind: dff, name: r }\n  - { kind: output, name: q }\nwires:\n  - d -> x\n  - r.q -> x\n  - x -> r.d\n  - r.q -> q\n');
    expect(feedback).not.toMatch(/NaN/);
    const names = Array.from({ length: 30 }, (_, i) => `g${i}`);
    const many = draw(`parts:\n  - { kind: input, name: in }\n${names.map(n => `  - { kind: nand, name: ${n} }`).join('\n')}\nwires:\n  - in -> g0\n  - in -> g0\n${names.slice(1).map((n, i) => `  - ${names[i]} -> ${n}\n  - in -> ${n}`).join('\n')}\n`);
    expect(many).not.toMatch(/NaN/);
  });
});

describe('in a document, and saved', () => {
  let fx: Fixture;
  beforeAll(() => { fx = makeFixture({ 'docs/d.md': '# D\n\n```logic\nid: sel\n' + CIRCUIT + '```\n' }); });
  afterAll(() => fx.cleanup());
  const xmllint = (() => { try { execFileSync('xmllint', ['--version'], { stdio: 'pipe' }); return true; } catch { return false; } })();

  it('is drawn, numbered, and its mistakes and warnings go to lore check', async () => {
    const ctx = newContext('r', '/tmp', 'a.md'); ctx.problems = []; ctx.lineNumbers = true;
    const out = await renderDocument('markdown', '```logic\n' + CIRCUIT + '```\n\n```logic\nparts: 3\n```\n\n```logic\nparts:\n  - { kind: and, name: lone }\n```\n', ctx);
    expect(out.html).toContain('data-logic="0"'); expect(out.html).toContain('Logic diagram error');
    expect(ctx.problems!.map(p => [p.kind, p.severity])).toEqual([['logic', 'warning'], ['logic', 'error'], ['logic', 'warning']]);   // acc.rst is not connected; the second is wrong; the third has loose inputs
  });
  it('makes a page and an SVG that need nothing else, as well-formed XML', () => {
    const html = standaloneLogic(CIRCUIT, 'html'), svg = standaloneLogic(CIRCUIT, 'svg');
    expect(html.text).not.toMatch(/<script|<link|<img|@import|[\s;{]color-scheme\s*:/i);
    expect(svg.text).toContain('<g class="logic">');
    expect(svg.text).not.toMatch(/var\(|--tm-|<script|<foreignObject|marker/);
    if (xmllint) for (const f of [svg, standaloneLogic('parts:\n  - { kind: input, name: "a&b <c>" }\ntitle: "<![CDATA[ ]]>"\n', 'svg')]) expect(() => execFileSync('xmllint', ['--noout', '-'], { input: f.text, stdio: 'pipe' })).not.toThrow();
    expect(logicFileName('logic')('Alu doc', 'sel', 'png')).toBe('alu-doc-sel.png');
  });
  it('is listed and exported like the other kinds', async () => {
    expect((await listTimelines(fx.repo, 'docs/d.md', 'r', 'logic')).timelines.map(t => [t.number, t.id])).toEqual([[1, 'sel']]);
    expect((await exportTimeline(fx.repo, 'docs/d.md', 'sel', 'svg', 'auto', 'r', undefined, 'logic')).filename).toBe('d-sel.svg');
  });
});

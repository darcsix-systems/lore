import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { toHtml } from 'hast-util-to-html';
import { parseGraph, type GraphError, type Flavour } from '../src/shared/graph/spec.ts';
import { drawGraph } from '../src/server/render/graph/draw.ts';
import { standaloneGraph, graphFileName } from '../src/server/render/graph/standalone.ts';
import { exportTimeline, listTimelines } from '../src/server/timelines.ts';
import { newContext, renderDocument } from '../src/server/render/index.ts';
import { KEYS } from '../src/shared/graph/vocab.ts';
import { makeFixture, type Fixture } from './helpers.ts';

const ok = (src: string, f: Flavour = 'block') => parseGraph(src, f);
const bad = (src: string, f: Flavour = 'block') => { try { parseGraph(src, f); } catch (e) { return e as GraphError; } throw new Error('expected an error'); };
const draw = (src: string, f: Flavour = 'block') => toHtml(drawGraph(parseGraph(src, f), 'T'), { space: 'svg' });

const BLOCK = `blocks:
  - CPU
  - { name: Bus, id: bus }
  - { name: Flash, type: mem, note: [1 MB, read-only] }
  - { name: Sys, contains: [CPU, bus] }
links:
  - CPU <-> bus: AXI
  - bus -> Flash
  - { from: Flash, to: CPU, label: irq, kind: "..>" }
`;
const STATE = `states:
  - Idle
  - { name: Run, type: ok }
transitions:
  - (*) -> Idle
  - Idle -> Run: start [ok]
  - Run -> Run: tick
  - Run -> (*)
`;

describe('reading a block diagram', () => {
  it('takes names, ids, notes and frames, and joins boxes by id or name', () => {
    const g = ok(BLOCK);
    expect(g.nodes.map(n => [n.id, n.parent, n.container])).toEqual([['cpu', 'sys', false], ['bus', 'sys', false], ['flash', null, false], ['sys', null, true]]);
    expect(g.nodes[2]!.notes).toEqual(['1 MB', 'read-only']);
    expect(g.edges.map(e => [e.from, e.to, e.label, e.kind])).toEqual([['cpu', 'bus', 'AXI', '<->'], ['bus', 'flash', '', '->'], ['flash', 'cpu', 'irq', '..>']]);
    expect(g.direction).toBe('right');
  });
  it('reads an arrow written without quotes, which YAML sees as a map with one key', () => {
    expect(ok('blocks: [A, B]\nlinks:\n  - A -> B: hello there\n').edges[0]).toMatchObject({ from: 'a', to: 'b', label: 'hello there' });
    expect(ok('blocks: ["Boot ROM", CPU]\nlinks:\n  - Boot ROM - CPU\n').edges[0]).toMatchObject({ from: 'boot-rom', to: 'cpu', kind: '-' });
  });
  it('colours by type, one colour for each', () => {
    const g = ok('style: { colors: { a: mint } }\nblocks:\n  - { name: X, type: a }\n  - { name: Y, type: b }\n  - { name: Z, type: a }\n');
    expect(g.nodes[0]!.paint).toEqual(g.nodes[2]!.paint);
    expect(g.nodes[0]!.paint).not.toEqual(g.nodes[1]!.paint);
    expect(bad('style: { colors: { q: mint } }\nblocks: [A]\n').message).toMatch(/no field has that type|names "q"/);
  });
  it('refuses what cannot be drawn, saying where', () => {
    expect(bad('blocks: []\n').message).toMatch(/needs "blocks"/);
    const u = bad('blocks: [A]\nlinks:\n  - A -> Nope\n');
    expect(u.message).toMatch(/there is no block "Nope"/);
    expect(u.path).toEqual(['links', 0, 'to']);
    expect(bad('blocks: [A, B]\nlinks:\n  - A to B\n').message).toMatch(/is not an arrow/);
    expect(bad('blocks:\n  - { name: A, id: x }\n  - { name: B, id: x }\n').message).toMatch(/used twice/);
    expect(bad('blocks:\n  - { name: A, contains: [A] }\n').message).toMatch(/cannot contain itself/);
    expect(bad('blocks:\n  - { name: A, contains: [C] }\n  - { name: B, contains: [C] }\n  - C\n').message).toMatch(/already inside another box/);
    expect(bad('blocks:\n  - { name: A, contains: [B] }\n  - { name: B, contains: [A] }\n').message).toMatch(/inside itself/);
    expect(bad('blocks:\n  - { name: F, contains: [A] }\n  - A\nlinks:\n  - F -> A\n').message).toMatch(/has boxes inside it/);
    expect(bad('blocks:\n  - A\n  - A\nlinks:\n  - A -> A\n').message).toMatch(/more than one box is called "A"/);
    expect(bad('blocks: [A]\nnope: 1\n').message).toMatch(/Unknown key "nope"/);
  });
  it('warns about a box nothing joins', () => {
    expect(ok('blocks: [A, B, C]\nlinks:\n  - A -> B\n').warnings.join()).toMatch(/C has no links/);
  });
});

describe('reading a state machine', () => {
  it('makes a start and an end mark of each [*] or (*), by whether it is a source or a target', () => {
    const g = ok(STATE, 'state');
    expect(g.nodes.filter(n => n.shape !== 'box').map(n => [n.shape, n.parent])).toEqual([['initial', null], ['final', null]]);
    expect(g.edges.map(e => [e.from, e.to])).toEqual([['start-1', 'idle'], ['idle', 'run'], ['run', 'run'], ['run', 'end-2']]);
    expect(g.direction).toBe('down');
    expect(ok('states: [A]\ntransitions:\n  - "[*] -> A"\n', 'state').nodes[1]!.shape).toBe('initial');
    expect(() => ok('blocks: [A]\nlinks:\n  - "[*] -> A"\n')).toThrow(/there is no block "\[\*\]"/);
  });
  it('can put the start inside a composite state', () => {
    const g = ok('states:\n  - { name: On, contains: [A] }\n  - A\ntransitions:\n  - { from: "[*]", to: A, in: On }\n', 'state');
    expect(g.nodes.find(n => n.shape === 'initial')!.parent).toBe('on');
  });
  it('knows its keys', () => {
    expect(KEYS.state.top.map(k => k.word)).toContain('transitions');
    expect(KEYS.block.top.map(k => k.word)).toContain('links');
    expect(bad('states: [A]\nlinks: []\n', 'state').message).toMatch(/Unknown key "links"/);
  });
});

describe('drawing', () => {
  it('draws boxes, frames, arrows with heads of their own, and labels, in the colours of their types', () => {
    const svg = draw(BLOCK);
    expect((svg.match(/class="gr-node/g) ?? []).length).toBe(3);
    expect(svg).toContain('gr-frame');
    expect((svg.match(/class="gr-head"/g) ?? []).length).toBe(4);       // <-> has two
    expect(svg).toContain('gr-dashed');
    expect(svg).toMatch(/class="gr-edge-label"[^>]*>AXI</);
    expect(svg).toContain('class="gr-node tm-c');
    expect(svg).not.toMatch(/NaN|marker/);
  });
  it('draws arrows in right angles with rounded corners, never as curves, and shares one crossbar between the arrows that leave a box', () => {
    const svg = draw(BLOCK);
    for (const m of svg.matchAll(/class="gr-line[^"]*"[^>]* d="([^"]+)"/g)) expect(m[1], m[1]).not.toMatch(/C/);
    // Arrows that leave one box share a trunk and one crossbar, as in an organisation chart: their turns are all at one place.
    const turnsOf = (src: string) => [...draw(src).matchAll(/class="gr-line"[^>]* d="M[\d. ]+L([\d.]+) /g)].map(m => m[1]);
    expect(new Set(turnsOf('direction: right\nblocks: [S, A, B, C, D]\nlinks:\n  - S -> A\n  - S -> B\n  - S -> C\n  - S -> D\n')).size).toBe(1);
  });
  it('puts boxes that tie in the order they were written', () => {
    const at = (svg: string, name: string) => Number(svg.match(new RegExp(`class="gr-name"[^>]* x="([\\d.]+)"[^>]*>${name}<`))![1]);
    const svg = draw('direction: down\nblocks: [S, Left, Middle, Right]\nlinks:\n  - S -> Left\n  - S -> Middle\n  - S -> Right\n');
    expect(at(svg, 'Left')).toBeLessThan(at(svg, 'Middle'));
    expect(at(svg, 'Middle')).toBeLessThan(at(svg, 'Right'));
  });
  it('takes an arrow that runs back round the outside of the boxes, not through the middle', () => {
    const svg = draw('states: [A, B, C]\ntransitions:\n  - A -> B\n  - B -> C\n  - C -> A: again\n', 'state');
    const right = Math.max(...[...svg.matchAll(/class="gr-box"[^>]* x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/g)].map(m => Number(m[1]) + Number(m[2])));
    const left = Math.min(...[...svg.matchAll(/class="gr-box"[^>]* x="([\d.]+)"/g)].map(m => Number(m[1])));
    const back = [...svg.matchAll(/class="gr-line"[^>]* d="([^"]+)"/g)].map(m => [...m[1]!.matchAll(/(?:[ML]|Q[\d. ]+ )([\d.]+) /g)].map(p => Number(p[1]))).find(xs => xs.some(x => x > right + 4 || x < left - 4));
    expect(back, 'one arrow runs outside the boxes').toBeTruthy();
    expect(svg).toMatch(/class="gr-edge-label"[^>]*>again</);
  });
  it('draws the start and end marks and a loop for an arrow from a state to itself', () => {
    const svg = draw(STATE, 'state');
    expect(svg).toContain('gr-dot'); expect(svg).toContain('gr-ring');
    expect(svg).toMatch(/class="gr-edge-label"[^>]*>tick</);
    expect(svg).not.toMatch(/NaN/);
  });
  it('lays the arrows out in the direction asked, and never paints a background', () => {
    const at = (svg: string, name: string) => { const m = svg.match(new RegExp(`class="gr-name"[^>]* x="([\\d.]+)" y="([\\d.]+)"[^>]*>${name}<`))!; return [Number(m[1]), Number(m[2])] as const; };
    const right = draw('direction: right\nblocks: [A, B]\nlinks:\n  - A -> B\n'), down = draw('direction: down\nblocks: [A, B]\nlinks:\n  - A -> B\n');
    expect(at(right, 'B')[0]).toBeGreaterThan(at(right, 'A')[0]);
    expect(at(down, 'B')[1]).toBeGreaterThan(at(down, 'A')[1]);
    expect(right).not.toMatch(/<rect[^>]*fill="/);
    expect(draw('direction: left\nblocks: [A, B]\nlinks:\n  - A -> B\n')).toBeTruthy();
    expect(draw('direction: up\nblocks: [A, B]\nlinks:\n  - A -> B\n')).toBeTruthy();
  });
  it('applies the style as attributes, and takes every text as text', () => {
    const svg = draw('style: { line-width: 3, arrow-width: 2, font-size: 16, font: "Inter, sans-serif", font-weight: 700 }\nblocks: ["<script>alert(1)</script>", B]\nlinks:\n  - "<script>alert(1)</script> -> B: <img src=x>"\n');
    expect(svg).toMatch(/<svg[^>]* font-size="16"/);
    expect(svg).toMatch(/class="gr-box" stroke-width="3"/);
    expect(svg).toMatch(/class="gr-line" stroke-width="2"/);
    expect(svg).not.toMatch(/<(script|img)[ >]/);
  });
  it('copes with a diagram of many boxes, with arrows in every direction, loops, frames inside frames', () => {
    const names = Array.from({ length: 30 }, (_, i) => `N${i}`);
    const links = names.flatMap((n, i) => [`${n} -> ${names[(i * 7 + 3) % 30]}`, `${n} -> ${names[(i + 1) % 30]}`]);
    const svg = draw(`blocks:\n${names.map(n => `  - ${n}`).join('\n')}\n  - { name: Outer, contains: [Inner, N0] }\n  - { name: Inner, contains: [N1, N2] }\nlinks:\n${links.map(l => `  - ${l}`).join('\n')}\n`);
    expect(svg).not.toMatch(/NaN/);
  });
});

describe('in a document, and saved', () => {
  let fx: Fixture;
  beforeAll(() => { fx = makeFixture({ 'docs/d.md': '# D\n\n```block\nid: soc\ntitle: SoC\n' + BLOCK + '```\n\n```state\nid: fsm\n' + STATE + '```\n' }); });
  afterAll(() => fx.cleanup());
  const xmllint = (() => { try { execFileSync('xmllint', ['--version'], { stdio: 'pipe' }); return true; } catch { return false; } })();

  it('is drawn, numbered by kind, and a mistake goes to lore check', async () => {
    const ctx = newContext('r', '/tmp', 'a.md'); ctx.problems = []; ctx.lineNumbers = true;
    const out = await renderDocument('markdown', '```block\n' + BLOCK + '```\n\n```state\nstates: 3\n```\n\n```block\nblocks: [A, B]\n```\n', ctx);
    expect(out.html).toContain('data-block="0"'); expect(out.html).toContain('data-block="1"');
    expect(out.html).toContain('State machine error');
    expect(ctx.problems!.filter(p => p.severity === 'error').map(p => p.kind)).toEqual(['state']);
    expect(ctx.problems!.filter(p => p.severity === 'warning').map(p => p.kind)).toEqual(['block']);   // the second block's boxes are not joined
  });
  it('makes a page and an SVG that need nothing else', () => {
    const html = standaloneGraph('block', BLOCK, 'html'), svg = standaloneGraph('state', STATE, 'svg');
    expect(html.text).not.toMatch(/<script|<link|<img|@import|[\s;{]color-scheme\s*:/i);
    expect(svg.text).toContain('<g class="graph">');
    expect(svg.text).not.toMatch(/var\(|--tm-|<script|<foreignObject|marker/);
    if (xmllint) for (const f of [svg, standaloneGraph('block', 'blocks: ["a&b <c>"]\ntitle: "<![CDATA[ ]]>"\n', 'svg')]) expect(() => execFileSync('xmllint', ['--noout', '-'], { input: f.text, stdio: 'pipe' })).not.toThrow();
    expect(graphFileName('block')('SoC doc', 'soc', 'svg')).toBe('soc-doc-soc.svg');
  });
  it('is listed and exported like the other kinds', async () => {
    expect((await listTimelines(fx.repo, 'docs/d.md', 'r', 'block')).timelines.map(t => [t.number, t.id])).toEqual([[1, 'soc']]);
    expect((await listTimelines(fx.repo, 'docs/d.md', 'r', 'state')).timelines.map(t => [t.number, t.id])).toEqual([[1, 'fsm']]);
    const out = await exportTimeline(fx.repo, 'docs/d.md', 'fsm', 'svg', 'auto', 'r', undefined, 'state');
    expect(out.filename).toBe('d-fsm.svg');
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { toHtml } from 'hast-util-to-html';
import { gapsOf, hexOf, parseMemory, sizeText, type MemoryError } from '../src/shared/memory/spec.ts';
import { drawMemory } from '../src/server/render/memory/draw.ts';
import { standaloneMemory, memoryFileName } from '../src/server/render/memory/standalone.ts';
import { exportTimeline, listTimelines } from '../src/server/timelines.ts';
import { newContext, renderDocument } from '../src/server/render/index.ts';
import { KEYS } from '../src/shared/memory/vocab.ts';
import { makeFixture, type Fixture } from './helpers.ts';

const ok = (src: string) => parseMemory(src);
const bad = (src: string) => { try { parseMemory(src); } catch (e) { return e as MemoryError; } throw new Error('expected an error'); };
const draw = (src: string, notes: string[] = []) => toHtml(drawMemory(parseMemory(src), 'u', 'T', notes), { space: 'svg' });

const MAP = `title: Map
style: { colors: { ram: sky } }
regions:
  - { name: DDR, base: 0x8000_0000, size: 1G, type: ram }
  - { name: ROM, base: 0x0, size: 64K, type: rom, attr: RX }
  - { name: SRAM, base: 0x2000_0000, end: 0x2003_FFFF, type: ram }
`;

describe('memory maps', () => {
  it('sorts regions by address, and reads sizes in bytes, K M G T, hex, or an end address', () => {
    const m = ok(MAP);
    expect(m.regions.map(r => r.name)).toEqual(['ROM', 'SRAM', 'DDR']);
    expect(m.regions.map(r => r.size)).toEqual([65536n, 262144n, 1073741824n]);
    expect(m.regions[1]!.end).toBe(0x2003FFFFn);
    const sizes = (s: string) => ok(`regions:\n  - { name: A, base: 0, size: ${s} }\n`).regions[0]!.size;
    expect(sizes('4096')).toBe(4096n);
    expect(sizes('"1.5M"')).toBe(1572864n);
    expect(sizes('0x1000')).toBe(4096n);
    expect(sizes('2KB')).toBe(2048n);
    expect(bad('regions:\n  - { name: A, base: 0, size: big }\n').message).toMatch(/must be a size/);
  });
  it('keeps addresses exact up to 128 bits', () => {
    const m = ok('width: 64\nregions:\n  - { name: A, base: "0xFFFF_FFFF_0000_0000", size: 4G }\n');
    expect(m.regions[0]!.end).toBe(0xFFFFFFFFFFFFFFFFn);
  });
  it('refuses overlaps, a region past the top, and both or neither of size and end, with the place', () => {
    const o = bad('regions:\n  - { name: A, base: 0, size: 1K }\n  - { name: B, base: 0x3FF, size: 1K }\n');
    expect(o.message).toMatch(/B overlaps A, which ends at 0x3FF/);
    expect(o.path).toEqual(['regions', 1, 'base']);
    expect(bad('width: 16\nregions:\n  - { name: A, base: 0xF000, size: 8K }\n').message).toMatch(/runs past the top/);
    expect(bad('regions:\n  - { name: A, base: 0 }\n').message).toMatch(/needs a "size" or an "end"/);
    expect(bad('regions:\n  - { name: A, base: 0, size: 1, end: 5 }\n').message).toMatch(/both size and end/);
    expect(bad('regions:\n  - { name: A, size: 1 }\n').message).toMatch(/needs a "base"/);
  });
  it('finds the unmapped space between regions', () => {
    expect(gapsOf(ok(MAP)).map(g => [hexOf(g.base), hexOf(g.end)])).toEqual([['0x10000', '0x1FFFFFFF'], ['0x20040000', '0x7FFFFFFF']]);
  });
  it('writes sizes the short way', () => {
    expect([1n, 1024n, 65536n, 1500n, 536608768n, 1073741824n].map(sizeText)).toEqual(['1 B', '1 KB', '64 KB', '1.5 KB', '511.8 MB', '1 GB']);
  });
  it('knows its keys', () => {
    expect(KEYS.region.map(k => k.word)).toEqual(expect.arrayContaining(['base', 'size', 'end']));
    expect(bad('regions:\n  - { name: A, base: 0, size: 1, nope: 1 }\n').message).toMatch(/Unknown key "nope"/);
  });
});

describe('drawing a memory map', () => {
  it('draws the highest address on top by default, and flips with order', () => {
    const y = (svg: string, name: string) => Number(svg.match(new RegExp(`class="mm-name"[^>]* y="([\\d.]+)"[^>]*>${name}<`))![1]);
    const a = draw(MAP);
    expect(y(a, 'DDR')).toBeLessThan(y(a, 'ROM'));
    const b = draw(MAP + 'order: low-top\n');
    expect(y(b, 'ROM')).toBeLessThan(y(b, 'DDR'));
  });
  it('hatches the gaps, unless gaps: false', () => {
    expect(draw(MAP)).toContain('mm-gap');
    expect(draw(MAP + 'gaps: false\n')).not.toContain('mm-gap');
  });
  it('sizes regions by scale, and grows a region to hold its notes', () => {
    const heights = (svg: string) => [...svg.matchAll(/class="mm-box"[^>]* height="([\d.]+)"/g)].map(m => Number(m[1]));
    expect(new Set(heights(draw(MAP.replace('attr: RX', 'attr: [RX]')))).size).toBeLessThanOrEqual(2);
    const log = heights(draw(MAP + 'scale: log\n'));
    expect(Math.max(...log)).toBeGreaterThan(Math.min(...log));
    const withNotes = heights(draw('regions:\n  - { name: A, base: 0, size: 1K, attr: [a, b, c] }\n  - { name: B, base: 1024, size: 1K }\n'));
    expect(Math.max(...withNotes)).toBeGreaterThan(40);
  });
  it('colours by type, takes text as text, and reports a name that does not fit', () => {
    const svg = draw(MAP);
    expect(svg).toContain('class="mm-region tm-c0"');
    const notes: string[] = [];
    const evil = draw('regions:\n  - { name: "<script>alert(1)</script>-and-a-very-long-name-indeed", base: 0, size: 1K }\n', notes);
    expect(evil).not.toContain('<script');
    expect(notes.join()).toMatch(/is cut short/);
  });
  it('is drawn in a document, with its number, and reports a mistake to lore check', async () => {
    const ctx = newContext('r', '/tmp', 'a.md'); ctx.problems = []; ctx.lineNumbers = true;
    const out = await renderDocument('markdown', '```memory\n' + MAP + '```\n\n```memory\nregions: 3\n```\n', ctx);
    expect(out.html).toContain('data-memory="0"');
    expect(ctx.problems).toMatchObject([{ severity: 'error', kind: 'memory' }]);
    expect(ctx.memories).toBeUndefined();
  });
});

describe('saving a memory map', () => {
  let fx: Fixture;
  beforeAll(() => { fx = makeFixture({ 'docs/soc.md': '# SoC\n\n```memory\nid: soc\n' + MAP + '```\n' }); });
  afterAll(() => fx.cleanup());
  const xmllint = (() => { try { execFileSync('xmllint', ['--version'], { stdio: 'pipe' }); return true; } catch { return false; } })();
  it('makes a page and an SVG that need nothing else, with colours written out', () => {
    const html = standaloneMemory(MAP, 'html'), svg = standaloneMemory(MAP, 'svg');
    expect(html.text).not.toMatch(/<script|<link|<img|@import|[\s;{]color-scheme\s*:/i);
    expect(svg.text).toContain('<g class="memory">');
    expect(svg.text).not.toMatch(/var\(|--tm-|<script|<foreignObject/);
    expect(memoryFileName('SoC map', 'soc', 'svg')).toBe('soc-map-soc.svg');
    if (xmllint) expect(() => execFileSync('xmllint', ['--noout', '-'], { input: svg.text, stdio: 'pipe' })).not.toThrow();
  });
  it('is listed and exported like the other kinds, by id', async () => {
    expect((await listTimelines(fx.repo, 'docs/soc.md', 'r', 'memory')).timelines.map(t => [t.number, t.id])).toEqual([[1, 'soc']]);
    const out = await exportTimeline(fx.repo, 'docs/soc.md', 'soc', 'svg', 'auto', 'r', undefined, 'memory');
    expect(out.filename).toBe('soc-soc.svg');
    expect(out.text).toContain('<svg');
  });
});

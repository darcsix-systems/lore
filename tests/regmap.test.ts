import { describe, expect, it } from 'vitest';
import { toHtml } from 'hast-util-to-html';
import { parseRegmap, type RegmapError } from '../src/shared/regmap/spec.ts';
import { drawRegmapBlock } from '../src/server/render/regmap/index.ts';
import { newContext, renderDocument } from '../src/server/render/index.ts';
import { KEYS } from '../src/shared/regmap/vocab.ts';
import { PALETTE_NAMES } from '../src/shared/register/vocab.ts';

const ok = (src: string) => parseRegmap(src);
const bad = (src: string) => { try { parseRegmap(src); } catch (e) { return e as RegmapError; } throw new Error('expected an error'); };
const html = (src: string, print = false) => { const b = drawRegmapBlock(src, 0, undefined, print); if (!b.ok) throw b.error; return toHtml(b.element, { space: 'html' }); };

const MAP = `base: 0x4000_0000
registers:
  - name: CTRL
    offset: 0x0
    fields:
      - { name: EN, bits: 1, type: RW, access: RW, reset: 1, desc: Enable. }
      - { name: MODE, bits: 3, type: RW, access: RW, reset: 0b101 }
  - { name: STATUS, offset: 0x4, access: RO, reset: 0xFF, desc: Status. }
  - { name: DATA, offset: "0x0000_0008", reset: 0 }
`;

describe('register maps', () => {
  it('reads addresses as numbers or text with underscores, and keeps them exact beyond 2^53', () => {
    const m = ok(MAP);
    expect(m.registers.map(r => r.offset)).toEqual([0n, 4n, 8n]);
    expect(m.base).toBe(0x4000_0000n);
    expect(ok('registers:\n  - { name: A, offset: "0xFFFF_FFFF_FFFF_FFF0", width: 64 }\n').registers[0]!.offset).toBe(0xFFFFFFFFFFFFFFF0n);
    expect(bad('registers:\n  - { name: A, offset: lots }\n').message).toMatch(/whole number such as 0x010/);
  });
  it('works out a register\'s reset and access from its fields when they agree', () => {
    const [ctrl, status] = ok(MAP).registers;
    expect(ctrl!.reset).toBe(0b1011n);       // EN=1 at bit 0, MODE=0b101 at bits 3:1
    expect(ctrl!.access).toBe('RW');
    expect(status!.reset).toBe(0xFFn);
    expect(ok('registers:\n  - { name: A, offset: 0, fields: [{ name: X, bits: 1 }] }\n').registers[0]!.reset).toBeNull();
  });
  it('refuses overlapping registers, and a name used twice, and says where', () => {
    const o = bad('registers:\n  - { name: A, offset: 0 }\n  - { name: B, offset: 2 }\n');
    expect(o.message).toMatch(/B overlaps A/);
    expect(o.path).toEqual(['registers', 1, 'offset']);
    expect(bad('registers:\n  - { name: A, offset: 0 }\n  - { name: A, offset: 4 }\n').message).toMatch(/listed twice/);
    expect(ok('width: 8\nregisters:\n  - { name: A, offset: 0 }\n  - { name: B, offset: 1 }\n').registers).toHaveLength(2);
  });
  it('warns about a register that is not at a multiple of its size', () => {
    expect(ok('registers:\n  - { name: A, offset: 6 }\n').warnings.join()).toMatch(/A is at 0x6, which is not a multiple of its size \(4 bytes\)/);
  });
  it('puts the error of a field inside a register at its place in the map', () => {
    const e = bad('registers:\n  - name: A\n    offset: 0\n    fields:\n      - { name: X, bits: 40 }\n');
    expect(e.message).toMatch(/add up to 40 bits, more than bits: 32/);
    expect(e.line).toBeGreaterThan(0);
    const u = bad('registers:\n  - name: A\n    offset: 0\n    fields:\n      - { name: X, bits: 1, nope: 1 }\n');
    expect(u.path).toEqual(['registers', 0, 'fields', 0, 'nope']);
  });
  it('gives a type one colour across all registers, and checks style.colors against the whole map', () => {
    const m = ok('style: { colors: { B: mint } }\nregisters:\n  - { name: R1, offset: 0, fields: [{ name: X, bits: 1, type: A }] }\n  - { name: R2, offset: 4, fields: [{ name: Y, bits: 1, type: A }, { name: Z, bits: 1, type: B }] }\n');
    const paint = (i: number, n: string) => m.registers[i]!.register!.fields.find(f => f.name === n)!.paint;
    expect(paint(0, 'X')).toEqual(paint(1, 'Y'));
    expect(paint(1, 'Z')).toEqual({ palette: PALETTE_NAMES.indexOf('mint') });
    expect(bad('style: { colors: { Q: mint } }\nregisters:\n  - { name: R, offset: 0, fields: [{ name: X, bits: 1 }] }\n').message).toMatch(/no field has that type/);
  });
  it('knows its keys', () => {
    expect(KEYS.top.map(k => k.word)).toContain('registers');
    expect(bad('registers:\n  - { name: A, offset: 0 }\nnope: 1\n').message).toMatch(/Unknown key "nope"/);
  });
});

describe('drawing a register map', () => {
  it('writes the summary table, then a diagram and a field table for each register that has fields', () => {
    const h = html(MAP);
    expect(h).toContain('<th>Address</th>');
    expect(h).toContain('0x40000000');
    expect(h).toMatch(/<a href="#regmap0-ctrl">CTRL<\/a>/);
    expect(h).toContain('id="regmap0-ctrl"');
    expect((h.match(/<svg/g) ?? []).length).toBe(1);              // only CTRL has fields
    expect(h).toContain('0x0000000B');
    expect(h).toMatch(/<td class="regmap-num">3:1<\/td>/);
    expect(html('diagrams: false\n' + MAP)).not.toContain('<svg');
    expect(html('registers:\n  - { name: A, offset: 0 }\n')).toContain('<th>Offset</th>');
  });
  it('takes everything the author wrote as text, never as markup', () => {
    const h = html('title: "<img src=x onerror=alert(1)>"\nregisters:\n  - { name: "A<b>", offset: 0, desc: "<script>alert(1)</script>" }\n');
    expect(h).not.toMatch(/<(img|b|script)[ >]/);
    expect(h).toContain('&#x3C;script>');
  });
  it('shows a mistake in place of the map, and is found by `lore check`', async () => {
    const ctx = newContext('r', '/tmp', 'a.md'); ctx.problems = []; ctx.lineNumbers = true;
    const out = await renderDocument('markdown', '# T\n\n```regmap\nregisters: 3\n```\n', ctx);
    expect(out.html).toContain('Register map error');
    expect(ctx.problems).toMatchObject([{ severity: 'error', kind: 'regmap' }]);
    expect(ctx.problems![0]!.line).toBeGreaterThanOrEqual(3);
  });
  it('draws in a document, in the PDF target too, and cannot be saved as a file', async () => {
    const out = await renderDocument('markdown', '```regmap\n' + MAP + '```\n', newContext('r', '/tmp', 'a.md'));
    expect(out.html).toContain('regmap-table');
    const pdf = newContext('r', '/tmp', 'a.md'); pdf.target = 'pdf';
    expect((await renderDocument('markdown', '```regmap\n' + MAP + '```\n', pdf)).html).toContain('regmap-fields');
    const { exportTimeline } = await import('../src/server/timelines.ts');
    await expect(exportTimeline('/tmp', 'a.md', undefined, 'svg', 'auto', 'r', undefined, 'regmap')).rejects.toThrow();
  });
});

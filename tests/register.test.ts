import { describe, expect, it } from 'vitest';
import { toHtml } from 'hast-util-to-html';
import { parseRegister, type RegisterError } from '../src/shared/register/spec.ts';
import { drawRegister } from '../src/server/render/register/draw.ts';
import { newContext, renderDocument } from '../src/server/render/index.ts';
import { KEYS, VALUES } from '../src/shared/register/vocab.ts';

const ok = (src: string) => parseRegister(src);
const bad = (src: string) => { try { parseRegister(src); } catch (e) { return e as RegisterError; } throw new Error('expected an error'); };
const draw = (src: string) => toHtml(drawRegister(parseRegister(src), 'u', 'T'), { space: 'svg' });

const BASE = 'bits: 8\nfields:\n  - { name: A, bits: 3 }\n  - { name: B, bits: 5 }\n';

describe('register fields', () => {
  it('lays the fields from bit 0 up, in the order they are listed', () => {
    const r = ok(BASE);
    expect(r.fields.map(f => [f.name, f.lo, f.width])).toEqual([['A', 0, 3], ['B', 3, 5]]);
    const rev = ok('order: msb-first\nfields:\n  - { name: B, bits: 5 }\n  - { name: A, bits: 3 }\n');
    expect(rev.fields.map(f => [f.name, f.lo, f.width])).toEqual([['A', 0, 3], ['B', 3, 5]]);
  });
  it('takes the width from the fields, and fills bits the fields leave with a reserved field', () => {
    expect(ok('fields:\n  - { name: A, bits: 4 }\n').bits).toBe(4);
    const r = ok('bits: 16\nfields:\n  - { name: A, bits: 4 }\n');
    expect(r.fields.at(-1)).toMatchObject({ name: '', lo: 4, width: 12, reserved: true });
    expect(bad('bits: 4\nfields:\n  - { name: A, bits: 6 }\n').message).toMatch(/add up to 6 bits, more than bits: 4/);
  });
  it('treats an unnamed field as reserved, and lets a named one be reserved too', () => {
    const r = ok('fields:\n  - { bits: 2 }\n  - { name: RES, bits: 2, reserved: true }\n  - { name: X, bits: 1 }\n');
    expect(r.fields.map(f => f.reserved)).toEqual([true, true, false]);
  });
  it('chooses lanes, and checks they divide the width', () => {
    expect(ok('bits: 64\nfields:\n  - { name: A, bits: 64 }\n').lanes).toBe(2);
    expect(ok('bits: 32\nlanes: 4\nfields:\n  - { name: A, bits: 32 }\n').lanes).toBe(4);
    expect(bad('bits: 32\nlanes: 5\nfields:\n  - { name: A, bits: 32 }\n').message).toMatch(/do not divide into 5 lanes/);
  });
  it('reads attributes, values and colours', () => {
    const r = ok('bits: 8\nfields:\n  - { name: A, bits: 4, attr: [RW, "reset 0"], value: 0xA, type: ctl }\n  - { name: B, bits: 4, attr: RO, value: "0b0011", color: "#0A8" }\nstyle: { colors: { ctl: rose } }\n');
    expect(r.fields[0]).toMatchObject({ attr: ['RW', 'reset 0'], value: '1010', paint: { palette: 3 } });
    expect(r.fields[1]).toMatchObject({ attr: ['RO'], value: '0011', paint: { hex: '#00aa88' } });
    expect(ok('fields:\n  - { name: A, bits: 70, value: "0x3_FFFF_FFFF_FFFF_FFFF" }\n').fields[0]!.value).toHaveLength(70);
  });
  it('says what is wrong, in words', () => {
    expect(bad('fields: []\n').message).toMatch(/at least one field/);
    expect(bad('fields:\n  - { name: A }\n').message).toMatch(/needs "bits"/);
    expect(bad('fields:\n  - { name: A, bits: 0 }\n').message).toMatch(/whole number from 1/);
    expect(bad('fields:\n  - { name: A, bits: 2, value: 4 }\n').message).toMatch(/does not fit in 2 bits/);
    expect(bad('fields:\n  - { name: A, bits: 2, value: "x" }\n').message).toMatch(/whole number such as/);
    expect(bad('fields:\n  - { name: A, bits: 2, nope: 1 }\n').message).toMatch(/Unknown key "nope"/);
    expect(bad('fields:\n  - { name: A, bits: 2, type: t }\nstyle: { colors: { zzz: sky } }\n').message).toMatch(/no field has that type/);
    expect(bad('fields:\n  - { name: A, bits: 2, attr: [a, b, c, d, e, f, g, h, i, j, k, l, m] }\n').message).toMatch(/at most 12 lines/);
    expect(bad('fields:\n  - { name: A, bits: 600 }\n').message).toMatch(/1 to 512/);
  });
  it('finds the line of a mistake', () => {
    expect(bad('title: T\nfields:\n  - { name: A, bits: 2 }\n  - { name: B, bits: 0 }\n').line).toBe(4);
  });
  it('reads the style, and refuses a font that could carry CSS', () => {
    expect(ok(`${BASE}style: { bit-width: 40, row-height: 60, lane-gap: 30, bit-ticks: false, fill: solid, font-size: 14, font: "Inter, sans-serif", font-weight: bold, palette: vivid }\n`).style)
      .toMatchObject({ bitWidth: 40, rowHeight: 60, laneGap: 30, bitTicks: false, fill: 'solid', fontSize: 14, font: 'Inter, sans-serif', fontWeight: 700, palette: 'vivid' });
    for (const f of ['x; color: red', 'a} b{', 'url(evil)', '<b>']) expect(bad(`${BASE}style: { font: "${f}" }\n`).message, f).toMatch(/style\.font/);
    expect(bad(`${BASE}style: { bit-width: 5 }\n`).message).toMatch(/bit-width/);
  });
  it('has a line of help for every key and value', () => {
    for (const section of Object.keys(KEYS) as Array<keyof typeof KEYS>) for (const k of KEYS[section]) expect(k.doc.length, `${section}.${k.word}`).toBeGreaterThan(10);
    for (const [key, words] of Object.entries(VALUES)) for (const w of words) expect(w.doc.length, `${key}.${w.word}`).toBeGreaterThan(3);
  });
});

describe('drawing a register', () => {
  it('draws each field as a box with its name, a bit number at each end and the notes below', () => {
    const svg = draw(`${BASE.replace('{ name: A, bits: 3 }', '{ name: A, bits: 3, attr: RW }')}`);
    expect((svg.match(/class="rg-box"/g) ?? []).length).toBe(2);
    expect(svg).toMatch(/class="rg-name"[^>]*>B</);
    expect(svg).toMatch(/class="rg-attr"[^>]*>RW</);
    expect([...svg.matchAll(/class="rg-bitno"[^>]*>(\d+)</g)].map(m => m[1])).toEqual(['0', '2', '3', '7']);
  });
  it('puts the highest bits on the left and in the top lane, and can flip the ends', () => {
    const x = (svg: string, name: string) => Number(new RegExp(`class="rg-name"[^>]* x="([\\d.]+)"[^>]*>${name}<`).exec(svg)![1]);
    const a = draw(BASE), b = draw(`${BASE}direction: lsb-left\n`);
    expect(x(a, 'B')).toBeLessThan(x(a, 'A'));
    expect(x(b, 'A')).toBeLessThan(x(b, 'B'));
    const two = draw('bits: 16\nlanes: 2\nfields:\n  - { name: LO, bits: 8 }\n  - { name: HI, bits: 8 }\n');
    const y = (name: string) => Number(new RegExp(`class="rg-name"[^>]* y="([\\d.]+)"[^>]*>${name}<`).exec(two)![1]);
    expect(y('HI')).toBeLessThan(y('LO'));
  });
  it('hatches a reserved field, and draws a value one digit under each bit', () => {
    const svg = draw('fields:\n  - { name: V, bits: 3, value: 5 }\n  - { bits: 2 }\n');
    expect(svg).toContain('class="rg-hatch"');
    expect([...svg.matchAll(/class="rg-value"[^>]*>(\d)</g)].map(m => m[1])).toEqual(['1', '0', '1']);
  });
  it('splits a field across lanes, naming it once', () => {
    const svg = draw('bits: 16\nlanes: 2\nfields:\n  - { name: LOW, bits: 4 }\n  - { name: WIDE, bits: 8 }\n  - { name: TOP, bits: 4 }\n');
    expect((svg.match(/class="rg-name"[^>]*>WIDE</g) ?? []).length).toBe(1);
    expect((svg.match(/class="rg-box"/g) ?? []).length).toBe(4);       // WIDE is in both lanes
  });
  it('turns a name sideways in a narrow field, and shortens one that fits neither way', () => {
    const narrow = draw('fields:\n  - { name: MODE, bits: 1 }\n  - { name: X, bits: 7 }\nstyle: { bit-width: 30, row-height: 60 }\n');
    expect(narrow).toMatch(/class="rg-name"[^>]*transform="rotate\(-90 [\d. ]+\)"[^>]*>MODE</);
    const never = draw('fields:\n  - { name: MODE, bits: 1, rotate: never }\n  - { name: X, bits: 7 }\n');
    expect(never).not.toContain('rotate(-90');
    expect(never).toContain('…');
    expect(draw('fields:\n  - { name: ABCDEFGHIJKLMNOPQRSTUVWXYZ, bits: 1, rotate: never }\n  - { name: X, bits: 7 }\n')).toContain('<title>ABCDEFGHIJKLMNOPQRSTUVWXYZ</title>');
  });
  it('sizes each lane by the sideways names in it, unless row-height is set', () => {
    const src = 'bits: 16\nlanes: 2\nfields:\n  - { name: LOWLOWLOW, bits: 1 }\n  - { bits: 7 }\n  - { name: HIGH, bits: 8 }\n';
    const h = (s: string) => [...s.matchAll(/class="rg-box"[^>]* height="([\d.]+)"/g)].map(m => Number(m[1]));
    const auto = h(draw(src));
    expect(Math.max(...auto)).toBeGreaterThan(Math.min(...auto));
    const fixed = h(draw(`${src}style: { row-height: 80 }\n`));
    expect(new Set(fixed)).toEqual(new Set([80]));
  });
  it('puts the lowest lane on top with lane-order: lsb-top', () => {
    const src = (o: string) => `bits: 16\nlanes: 2\n${o}fields:\n  - { name: LOW, bits: 8 }\n  - { name: HIGH, bits: 8 }\n`;
    const y = (s: string, name: string) => Number(s.match(new RegExp(`class="rg-name"[^>]* y="([\\d.]+)"[^>]*>${name}<`))![1]);
    const a = draw(src(''));
    expect(y(a, 'HIGH')).toBeLessThan(y(a, 'LOW'));
    const b = draw(src('lane-order: lsb-top\n'));
    expect(y(b, 'LOW')).toBeLessThan(y(b, 'HIGH'));
  });
  it('applies the style as attributes, and is never larger than its own width', () => {
    const svg = draw(`${BASE}style: { line-width: 3, font-size: 16, font: "Inter, sans-serif", font-weight: 700 }\n`);
    expect(svg).toMatch(/<svg[^>]* font-size="16"/);
    expect(svg).toMatch(/<svg[^>]* font-family="Inter, sans-serif"/);
    expect(svg).toMatch(/class="rg-box" stroke-width="3"/);
    expect(svg).toMatch(/class="rg-name" font-weight="700"/);
    const w = svg.match(/width="([\d.]+)"/)![1];
    expect(svg).toContain(`max-width:${w}px`);
    expect(svg).not.toContain('var(');
  });
  it('puts author text only in text nodes', () => {
    const svg = draw('title: "<script>alert(1)</script>"\nfields:\n  - { name: "A&B", bits: 4, attr: "<b>x</b>" }\n');
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('<b>');
    expect(svg).toContain('&#x26;');
  });
});

describe('register diagrams in documents', () => {
  const GOOD = 'bits: 8\nfields:\n  - { name: A, bits: 4, type: t }\n  - { name: B, bits: 4 }\n';
  const render = async (kind: 'markdown' | 'asciidoc', text: string, target: 'screen' | 'pdf' = 'screen') => {
    const ctx = newContext('r', '/nonexistent', kind === 'markdown' ? 'a.md' : 'a.adoc', undefined, target);
    ctx.registers = []; ctx.problems = []; ctx.lineNumbers = kind === 'markdown'; ctx.sourceLines = kind === 'markdown';
    const out = await renderDocument(kind, text, ctx);
    return { html: out.html, ctx };
  };
  it('is drawn in Markdown and AsciiDoc, numbered in order, with the palette class and the scroll marker', async () => {
    const md = await render('markdown', `# T\n\n\`\`\`register\n${GOOD}\`\`\`\n\n\`\`\`register\n${GOOD}style: { palette: vivid }\n\`\`\`\n`);
    expect([...md.html.matchAll(/data-register="(\d+)"/g)].map(m => m[1])).toEqual(['0', '1']);
    expect(md.html).toMatch(/class="register tm-pastel"/);
    expect(md.html).toMatch(/class="register tm-vivid"/);
    expect(md.html).toMatch(/<div class="register[^"]*"[^>]*data-source-line="\d+"/);
    expect(md.ctx.registers!.map(e => e.key.length)).toEqual([12, 12]);
    const adoc = await render('asciidoc', `= T\n\n[source,register]\n----\n${GOOD}----\n`);
    expect(adoc.html).toContain('data-register="0"');
  });
  it('shows a mistake above the source and reports it with its line', async () => {
    const { html, ctx } = await render('markdown', '# T\n\n```register\nfields:\n  - { name: A, bits: 0 }\n```\n');
    expect(html).toContain('Register diagram error:');
    expect(html).toContain('register-failed');
    expect(ctx.problems).toEqual([expect.objectContaining({ severity: 'error', kind: 'register', line: 5 })]);
    expect(ctx.registers![0]!.error).toMatch(/whole number/);
  });
  it('is drawn in the official style for print, whatever the document asks', async () => {
    const asked = `${GOOD}style: { line-width: 4, font-size: 24, font: "Georgia", font-weight: 700, palette: vivid }\n`;
    const screen = (await render('markdown', `\`\`\`register\n${asked}\`\`\`\n`)).html;
    const print = (await render('markdown', `\`\`\`register\n${asked}\`\`\`\n`, 'pdf')).html;
    expect(screen).toContain('font-size="24"');
    expect(print).toContain('font-size="12"');
    expect(print).not.toContain('Georgia');
    expect(print).toContain('tm-vivid');
  });
});

import { describe, expect, it } from 'vitest';
import { toHtml } from 'hast-util-to-html';
import { parseTiming } from '../src/shared/timing/spec.ts';
import { drawTiming } from '../src/server/render/timing/draw.ts';

const draw = (src: string) => toHtml(drawTiming(parseTiming(src), 'u', 'T'), { space: 'svg' });
const BASE = 'signals:\n  - { name: CLK, clock: rising }\n  - { name: D, wave: "x [A] . x" }\narrows:\n  - "CLK@1 -> D@2: go"\n';

describe('drawing a timing diagram', () => {
  it('applies the style settings as attributes, so a file needs no custom properties', () => {
    const svg = draw(`${BASE}style: { line-width: 3, arrow-width: 2.5, grid-width: 2, font-size: 16, font: "Inter, sans-serif", font-weight: 700 }\ngrid: ticks\n`);
    expect(svg).toMatch(/<svg[^>]* font-size="16"/);
    expect(svg).toMatch(/<svg[^>]* font-family="Inter, sans-serif"/);
    expect(svg).toMatch(/class="tm-wave" stroke-width="3"/);
    expect(svg).toMatch(/class="tm-arrow" stroke-width="2.5"/);
    expect(svg).toMatch(/class="tm-grid" stroke-width="2"/);
    expect(svg).toMatch(/class="tm-name" font-weight="700"/);
    expect(svg).not.toContain('var(');
  });
  it('uses the defaults, and no font family, when nothing is set', () => {
    const svg = draw(BASE);
    expect(svg).toMatch(/<svg[^>]* font-size="12"/);
    expect(svg).not.toContain('font-family');
  });
  it('is wider and taller when the text is larger', () => {
    const size = (s: string) => { const m = s.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)!; return [Number(m[1]), Number(m[2])]; };
    const small = size(draw(`title: T\n${BASE}style: { font-size: 10 }\n`)), big = size(draw(`title: T\n${BASE}style: { font-size: 20 }\n`));
    expect(big[0]).toBeGreaterThan(small[0]!);
    expect(big[1]).toBeGreaterThan(small[1]!);
  });
  it('puts author text only in text nodes', () => {
    const svg = draw('title: "<script>alert(1)</script>"\nsignals:\n  - { name: "A&B", wave: "[<b>x</b>]" }\n');
    expect(svg).not.toContain('<script');
    expect(svg).not.toContain('<b>');
    expect(svg).toContain('&#x26;');
  });
});

describe('timing diagrams in documents', async () => {
  const { newContext, renderDocument } = await import('../src/server/render/index.ts');
  const MD = (body: string) => `# T\n\n\`\`\`timing\n${body}\`\`\`\n`;
  const GOOD = 'signals:\n  - { name: CLK, clock: rising }\n  - { name: D, wave: "x [A] . x" }\nticks: 4\n';
  const render = async (kind: 'markdown' | 'asciidoc', text: string, target: 'screen' | 'pdf' = 'screen') => {
    const ctx = newContext('r', '/nonexistent', kind === 'markdown' ? 'a.md' : 'a.adoc', undefined, target);
    ctx.timings = []; ctx.problems = []; ctx.lineNumbers = kind === 'markdown'; ctx.sourceLines = kind === 'markdown';
    const out = await renderDocument(kind, text, ctx);
    return { html: out.html, ctx };
  };
  it('draws a block in Markdown and AsciiDoc, numbered in order, keeping the palette class', async () => {
    const md = await render('markdown', `${MD(GOOD)}\n${MD(`${GOOD}style: { palette: vivid }\n`)}`);
    expect([...md.html.matchAll(/data-timing="(\d+)"/g)].map(m => m[1])).toEqual(['0', '1']);
    expect(md.html).toMatch(/class="timing tm-pastel"/);
    expect(md.html).toMatch(/class="timing tm-vivid"/);
    expect(md.html).toMatch(/<div class="timing[^"]*"[^>]*data-source-line="\d+"/);
    expect(md.ctx.timings!.map(e => [e.error, e.key.length])).toEqual([[undefined, 12], [undefined, 12]]);
    const adoc = await render('asciidoc', `= T\n\n[source,timing]\n----\n${GOOD}----\n`);
    expect(adoc.html).toContain('data-timing="0"');
    expect(adoc.html).toContain('class="tm"');
  });
  it('shows a mistake above the source and reports it with its line', async () => {
    const { html, ctx } = await render('markdown', MD('signals:\n  - { name: A, wave: "0 q" }\n'));
    expect(html).toContain('Timing diagram error:');
    expect(html).toContain('timing-failed');
    expect(ctx.problems).toEqual([expect.objectContaining({ severity: 'error', kind: 'timing', line: 5, message: expect.stringContaining('"q"') })]);
    expect(ctx.timings![0]!.error).toMatch(/"q"/);
  });
  it('is drawn in the official style for print, whatever the document asks', async () => {
    const asked = `${GOOD}style: { line-width: 4, font-size: 24, font: "Georgia", font-weight: 700, palette: vivid }\n`;
    const screen = (await render('markdown', MD(asked))).html;
    const print = (await render('markdown', MD(asked), 'pdf')).html;
    expect(screen).toContain('font-size="24"');
    expect(print).toContain('font-size="12"');
    expect(print).not.toContain('Georgia');
    expect(print).toContain('tm-vivid');                     // the colours are the content's own
  });
});

describe('drawing size', () => {
  it('is never larger than its own width, so the text keeps the size that was asked for', () => {
    const svg = draw('signals:\n  - { name: A, wave: "0 1" }\n');
    const w = svg.match(/width="([\d.]+)"/)![1];
    expect(svg).toContain(`max-width:${w}px`);
  });
});

describe('clock pulses and bottom measures', () => {
  it('draws a p pulse high for the first half of its tick, rising on the tick boundary', () => {
    const svg = draw('ticks: 2\nsignals:\n  - { name: C, clock: rising }\nstyle: { tick-width: 40, slope: 0 }\n');
    const d = svg.match(/class="tm-wave" stroke-width="[\d.]+" d="([^"]+)"/)![1]!;
    const pts = d.replace(/^M/, '').split('L').map(p => p.split(' ').map(Number) as [number, number]);
    const [x0] = pts[0]!;
    const low = pts[0]![1], high = Math.min(...pts.map(p => p[1]));
    expect(pts[1]).toEqual([x0, high]);                       // rises at once at the start of the tick (slope 0)
    expect(pts[2]![0]).toBeCloseTo(x0 + 20);                  // and falls in the middle
    expect(pts[2]![1]).toBe(high);
    expect(pts[3]).toEqual([x0 + 20, low]);
  });
  it('puts two measures that do not touch in one lane, and two that do in two', () => {
    const base = 'signals:\n  - { name: D, wave: "0 1 0 1 0 1" }\narrows:\n';
    const height = (arrows: string) => Number(draw(base + arrows).match(/viewBox="0 0 [\d.]+ ([\d.]+)"/)![1]);
    const apart = height('  - { from: D@0, to: D@1, kind: "<->", place: bottom }\n  - { from: D@3, to: D@4, kind: "<->", place: bottom }\n');
    const touching = height('  - { from: D@0, to: D@2, kind: "<->", place: bottom }\n  - { from: D@1, to: D@3, kind: "<->", place: bottom }\n');
    expect(touching).toBeGreaterThan(apart);
  });
});

describe('bus labels and breaks', () => {
  it('puts a label in the widest stretch between breaks, never across one', () => {
    const svg = draw('signals:\n  - { name: A, wave: "[LONGER] . | . ." }\nstyle: { tick-width: 40 }\n');
    const x = Number(svg.match(/class="tm-bus-text"[^>]* x="([\d.]+)"/)![1]);
    const first = Number(svg.match(/<path class="tm-wave"[^>]* d="M([\d.]+)/)![1]);   // the left end of the wave, where the bus starts
    const mid = first + 2.5 * 40;                                                        // the middle of the whole value: the break is here
    expect(x).toBeLessThan(mid - 0.17 * 40);
  });
});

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

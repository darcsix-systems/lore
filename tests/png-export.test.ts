import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { enginePath } from '../src/server/pdf/engine.ts';
import { chooseTimelineFormat, exportTimeline, type DiagramKind } from '../src/server/timelines.ts';
import { makeApp, makeFixture, type Fixture } from './helpers.ts';

const haveEngine = existsSync(enginePath());
const DOC = '# Diagrams\n\n```timeline\nid: tl\nrows:\n  - milestones: [{ name: M, date: 2026-02-01 }]\n```\n\n```timing\nid: tm\nsignals:\n  - { name: A, wave: "0 1 0" }\n```\n\n```register\nid: rg\nfields:\n  - { name: A, bits: 8 }\n```\n\n```memory\nid: mm\nregions:\n  - { name: A, base: 0, size: 4K }\n```\n\n```block\nid: bk\nblocks: [A, B]\nlinks:\n  - A -> B\n```\n\n```state\nid: st\nstates: [A, B]\ntransitions:\n  - A -> B\n```\n\n```logic\nid: lg\nparts:\n  - { kind: input, name: a }\n  - { kind: not, name: n1 }\nwires:\n  - a -> n1\n```\n';

let fx: Fixture;
beforeAll(() => { fx = makeFixture({ 'docs/d.md': DOC }); });
afterAll(() => fx.cleanup());

/** Width, height and colour type from the PNG header. */
const header = (b: Uint8Array) => { const v = new DataView(b.buffer, b.byteOffset); return { sig: Buffer.from(b.subarray(0, 8)).toString('hex'), width: v.getUint32(16), height: v.getUint32(20), colour: b[25] }; };

describe('choosing the format of a saved diagram', () => {
  it('takes png from --format or from the name, and the two must agree', () => {
    expect(chooseTimelineFormat('a.png', undefined)).toBe('png');
    expect(chooseTimelineFormat(undefined, 'png')).toBe('png');
    expect(chooseTimelineFormat('a.svg', undefined)).toBe('svg');
    expect(chooseTimelineFormat('a.htm', undefined)).toBe('html');
    expect(() => chooseTimelineFormat('a.png', 'svg')).toThrow(/does not match/);
    expect(() => chooseTimelineFormat('a.pdf', undefined)).toThrow(/\.png/);
    expect(() => chooseTimelineFormat(undefined, 'gif')).toThrow(/html, svg or png/);
  });
});

describe.skipIf(!haveEngine)('saving a diagram as a PNG', () => {
  for (const [kind, id] of [['timeline', 'tl'], ['timing', 'tm'], ['register', 'rg'], ['memory', 'mm'], ['block', 'bk'], ['state', 'st'], ['logic', 'lg']] as Array<[DiagramKind, string]>) {
    it(`makes a transparent picture of a ${kind}`, async () => {
      const out = await exportTimeline(fx.repo, 'docs/d.md', id, 'png', 'dark', 'r', undefined, kind);
      expect(out.contentType).toBe('image/png');
      expect(out.filename).toBe(`d-${id}.png`);
      const h = header(out.bytes!);
      expect(h.sig).toBe('89504e470d0a1a0a');
      expect(h.colour).toBe(6);                                   // RGBA: it has an alpha channel
      expect(h.width).toBeGreaterThan(100); expect(h.height).toBeGreaterThan(40);
    }, 30_000);
  }
  it('is twice as large by default, and the scale can be 1 to 4', async () => {
    const one = header((await exportTimeline(fx.repo, 'docs/d.md', 'mm', 'png', 'light', 'r', undefined, 'memory', 1)).bytes!);
    const two = header((await exportTimeline(fx.repo, 'docs/d.md', 'mm', 'png', 'light', 'r', undefined, 'memory')).bytes!);
    const nine = header((await exportTimeline(fx.repo, 'docs/d.md', 'mm', 'png', 'light', 'r', undefined, 'memory', 9)).bytes!);
    expect(two.width).toBe(one.width * 2);
    expect(nine.width).toBe(one.width * 4);                       // capped
  }, 60_000);
  it('is sent by the API as a download', async () => {
    const t = await makeApp(fx.repo);
    const res = await t.send('POST', `/api/memory/${t.repos[0]!.id}/docs/d.md?n=1&format=png&scheme=dark`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/png');
    expect(res.headers.get('content-disposition')).toContain('d-mm.png');
    expect(Buffer.from(await res.arrayBuffer()).subarray(1, 4).toString()).toBe('PNG');
    expect((await t.send('POST', `/api/memory/${t.repos[0]!.id}/docs/d.md?n=1&format=gif`)).status).toBe(400);
  }, 30_000);
});

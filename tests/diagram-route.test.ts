import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, makeFixture, type Fixture } from './helpers.ts';
import { diagramAt } from '../src/client/diagramEditor.ts';
import { EditorState } from '@codemirror/state';

let fx: Fixture;
let t: Awaited<ReturnType<typeof makeApp>>;
beforeAll(async () => { fx = makeFixture({ 'a.md': '# A\n' }); t = await makeApp(fx.repo); });
afterAll(() => fx.cleanup());

describe('drawing one diagram for the editor', () => {
  const draw = (lang: string, source: string) => t.send('POST', '/api/diagram', { lang, source });
  it('draws each kind of diagram, alone', async () => {
    const cases: Array<[string, string, RegExp]> = [
      ['timeline', 'rows:\n  - milestones: [{ name: M, date: 2026-02-01 }]\n', /data-timeline=/],
      ['timing', 'signals:\n  - { name: A, wave: "0 1" }\n', /class="timing/],
      ['register', 'fields:\n  - { name: A, bits: 8 }\n', /class="register/],
      ['regmap', 'registers:\n  - { name: R, offset: 0 }\n', /class="regmap/],
      ['memory', 'regions:\n  - { name: M, base: 0, size: 4K }\n', /class="memory/],
    ];
    for (const [lang, source, re] of cases) {
      const res = await draw(lang, source);
      expect(res.status, lang).toBe(200);
      const body = await res.json();
      expect(body.html, lang).toMatch(re);
      expect(body.error).toBeUndefined();
    }
  });
  it('says what is wrong, with the line, instead of a drawing', async () => {
    const body = await (await draw('register', 'fields:\n  - { name: A, bits: 0 }\n')).json();
    expect(body.error).toMatch(/whole number/);
    expect(body.html).toBeUndefined();
  });
  it('takes the text as text, and refuses a kind it does not know or an oversize body', async () => {
    const body = await (await draw('memory', 'title: "<script>alert(1)</script>"\nregions:\n  - { name: M, base: 0, size: 4K }\n')).json();
    expect(body.html).not.toContain('<script');
    expect((await draw('mermaid', 'graph TD')).status).toBe(400);
    expect((await draw('timing', 'x'.repeat(140_000))).status).toBe(400);
    expect((await t.send('POST', '/api/diagram', { lang: 'timing' })).status).toBe(400);
  });
  it('reports a warning for text that does not fit', async () => {
    const body = await (await draw('register', 'fields:\n  - { name: ABCDEFGHIJKLMNOPQRSTUVWXYZ, bits: 1, rotate: never }\n  - { name: X, bits: 7 }\n')).json();
    expect(body.warnings.join()).toMatch(/cut short/);
  });
});

describe('finding the diagram the cursor is in', () => {
  const doc = (text: string) => EditorState.create({ doc: text }).doc;
  const LANGS = ['timeline', 'timing', 'register', 'regmap', 'memory'];
  const MD = '# T\n\ntext\n\n```register\nfields:\n  - { name: A, bits: 4 }\n```\n\nafter\n\n```mermaid\ngraph TD\n```\n';
  it('is the block when the cursor is inside it or on its fences, and nothing elsewhere', () => {
    const d = doc(MD);
    const at = (line: number) => diagramAt(d, d.line(line).from, 'markdown', LANGS);
    expect(at(1)).toBeNull(); expect(at(3)).toBeNull();
    for (const n of [5, 6, 7, 8]) expect(at(n), String(n)).toEqual({ lang: 'register', source: 'fields:\n  - { name: A, bits: 4 }' });
    expect(at(10)).toBeNull();
    expect(at(12)).toBeNull();                                   // a Mermaid block is not one of ours
  });
  it('finds a [source,memory] block in AsciiDoc', () => {
    const d = doc('= T\n\n[source,memory]\n----\nregions:\n  - { name: M, base: 0, size: 1K }\n----\n');
    expect(diagramAt(d, d.line(5).from, 'asciidoc', LANGS)?.lang).toBe('memory');
    expect(diagramAt(d, d.line(1).from, 'asciidoc', LANGS)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { CompletionContext } from '@codemirror/autocomplete';
import { fillFields, templateFor, diagnose, type DocKind } from '../src/client/diagramEditor.ts';
import { REGMAP_SPEC, regmapCompletion, regmapContextAt } from '../src/client/regmapEditor.ts';
import { asciidocParser } from '../src/client/asciidoc.ts';
import { StringStream } from '@codemirror/language';
import { parseRegmap } from '../src/shared/regmap/spec.ts';

const docOf = (text: string) => EditorState.create({ doc: text }).doc;
const cursor = (marked: string) => { const pos = marked.indexOf('|'); return { doc: docOf(marked.replace('|', '')), pos }; };
const fenced = (body: string) => '# Doc\n\n```regmap\n' + body + '\n```\n';
const options = (marked: string) => {
  const { doc, pos } = cursor(marked);
  const r = regmapCompletion('markdown')(new CompletionContext(EditorState.create({ doc }), pos, true));
  return (r as { options: Array<{ label: string }> } | null)?.options.map(o => o.label) ?? [];
};

describe('writing a register map', () => {
  it('knows which settings the cursor is among: the map, a register, a field', () => {
    const at = (m: string) => { const { doc, pos } = cursor(m); return regmapContextAt(doc, pos, 'markdown'); };
    expect(at(fenced('|'))).toMatchObject({ type: 'key', section: 'top' });
    expect(at(fenced('registers:\n  - name: A\n    |'))).toMatchObject({ type: 'key', section: 'register' });
    expect(at(fenced('registers:\n  - name: A\n    offset: 0\n    fields:\n      - { name: X, | }'))).toMatchObject({ type: 'key', section: 'field' });
  });
  it('offers the words of each', () => {
    expect(options(fenced('registers:\n  - name: A\n    o|'))).toContain('offset');
    expect(options(fenced('registers:\n  - name: A\n    offset: 0\n    fields:\n      - { name: X, a| }'))).toEqual(expect.arrayContaining(['access', 'attr']));
    expect(options(fenced('regis|'))).toContain('registers');
  });
  it('colours a [source,regmap] block in AsciiDoc as YAML', () => {
    const state = asciidocParser.startState!(2);
    const out: string[] = [];
    for (const line of ['[source,regmap]', '----', 'registers:', '  - { name: A, offset: 0x10 }', '----']) {
      const stream = new StringStream(line, 2, 2);
      while (!stream.eol()) { const k = asciidocParser.token(stream, state); if (k) out.push(`${stream.current()}:${k}`); stream.start = stream.pos; }
    }
    expect(out).toContain('registers:propertyName');
    expect(out).not.toContain('registers:monospace');
  });
  for (const kind of ['markdown', 'asciidoc'] as DocKind[]) {
    it(`inserts a valid register map as it stands (${kind})`, () => {
      const body = fillFields(templateFor(REGMAP_SPEC, kind)).split('\n').slice(kind === 'markdown' ? 1 : 2, -1).join('\n');
      const m = parseRegmap(body);
      expect(m.registers.map(r => r.name)).toEqual(['CTRL', 'STATUS']);
      expect(m.registers[0]!.register!.fields.map(f => f.name)).toEqual(['EN', 'MODE', '']);
    });
  }
  it('shows a mistake in a register map as it is typed', async () => {
    const d = await diagnose(docOf(fenced('registers:\n  - { name: A, offset: 0 }\n  - { name: A, offset: 4 }')), 'markdown', REGMAP_SPEC);
    expect(d).toHaveLength(1);
    expect(d[0]!.message).toMatch(/listed twice/);
  });
});

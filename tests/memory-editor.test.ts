import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { CompletionContext } from '@codemirror/autocomplete';
import { fillFields, templateFor, diagnose, type DocKind } from '../src/client/diagramEditor.ts';
import { MEMORY_SPEC, memoryCompletion, memoryContextAt } from '../src/client/memoryEditor.ts';
import { asciidocParser } from '../src/client/asciidoc.ts';
import { StringStream } from '@codemirror/language';
import { parseMemory } from '../src/shared/memory/spec.ts';

const docOf = (text: string) => EditorState.create({ doc: text }).doc;
const cursor = (marked: string) => { const pos = marked.indexOf('|'); return { doc: docOf(marked.replace('|', '')), pos }; };
const fenced = (body: string) => '# Doc\n\n```memory\n' + body + '\n```\n';
const options = (marked: string) => {
  const { doc, pos } = cursor(marked);
  const r = memoryCompletion('markdown')(new CompletionContext(EditorState.create({ doc }), pos, true));
  return (r as { options: Array<{ label: string }> } | null)?.options.map(o => o.label) ?? [];
};

describe('writing a memory map', () => {
  it('knows which settings the cursor is among: the map, a region', () => {
    const at = (m: string) => { const { doc, pos } = cursor(m); return memoryContextAt(doc, pos, 'markdown'); };
    expect(at(fenced('|'))).toMatchObject({ type: 'key', section: 'top' });
    expect(at(fenced('regions:\n  - { name: A, | }'))).toMatchObject({ type: 'key', section: 'region' });
    expect(at(fenced('order: |'))).toMatchObject({ type: 'value', key: 'order' });
  });
  it('offers the words of each', () => {
    expect(options(fenced('regions:\n  - { name: A, b| }'))).toContain('base');
    expect(options(fenced('order: |'))).toEqual(['high-top', 'low-top']);
  });
  it('colours a [source,memory] block in AsciiDoc as YAML', () => {
    const state = asciidocParser.startState!(2);
    const out: string[] = [];
    for (const line of ['[source,memory]', '----', 'regions:', '  - { name: A, base: 0x10, size: 4K }', '----']) {
      const stream = new StringStream(line, 2, 2);
      while (!stream.eol()) { const k = asciidocParser.token(stream, state); if (k) out.push(`${stream.current()}:${k}`); stream.start = stream.pos; }
    }
    expect(out).toContain('regions:propertyName');
    expect(out).not.toContain('regions:monospace');
  });
  for (const kind of ['markdown', 'asciidoc'] as DocKind[]) {
    it(`inserts a valid memory map as it stands (${kind})`, () => {
      const body = fillFields(templateFor(MEMORY_SPEC, kind)).split('\n').slice(kind === 'markdown' ? 1 : 2, -1).join('\n');
      expect(parseMemory(body).regions.map(r => r.name)).toEqual(['Boot ROM', 'SRAM', 'Peripherals']);
    });
  }
  it('shows a mistake in a memory map as it is typed', async () => {
    const d = await diagnose(docOf(fenced('regions:\n  - { name: A, base: 0, size: 1K }\n  - { name: B, base: 0x10, size: 1K }')), 'markdown', MEMORY_SPEC);
    expect(d).toHaveLength(1);
    expect(d[0]!.message).toMatch(/overlaps/);
  });
});

import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { CompletionContext } from '@codemirror/autocomplete';
import { StringStream } from '@codemirror/language';
import { fillFields, templateFor, diagnose, type DocKind } from '../src/client/diagramEditor.ts';
import { LOGIC_SPEC, logicCompletion, logicContextAt } from '../src/client/logicEditor.ts';
import { asciidocParser } from '../src/client/asciidoc.ts';
import { parseLogic } from '../src/shared/logic/spec.ts';

const docOf = (text: string) => EditorState.create({ doc: text }).doc;
const cursor = (marked: string) => { const pos = marked.indexOf('|'); return { doc: docOf(marked.replace('|', '')), pos }; };
const fenced = (body: string) => '# Doc\n\n```logic\n' + body + '\n```\n';
const options = (marked: string) => {
  const { doc, pos } = cursor(marked);
  const r = logicCompletion('markdown')(new CompletionContext(EditorState.create({ doc }), pos, true));
  return (r as { options: Array<{ label: string }> } | null)?.options.map(o => o.label) ?? [];
};

describe('writing a logic diagram', () => {
  it('knows which settings the cursor is among, and offers the words and the kinds', () => {
    const at = (m: string) => { const { doc, pos } = cursor(m); return logicContextAt(doc, pos, 'markdown'); };
    expect(at(fenced('|'))).toMatchObject({ type: 'key', section: 'top' });
    expect(at(fenced('parts:\n  - { kind: and, | }'))).toMatchObject({ type: 'key', section: 'part' });
    expect(at(fenced('wires:\n  - { from: a, | }'))).toMatchObject({ type: 'key', section: 'wire' });
    expect(options(fenced('parts:\n  - { kind: and, inp| }'))).toContain('inputs');
    expect(options(fenced('parts:\n  - { kind: | }'))).toEqual(expect.arrayContaining(['and', 'mux', 'dff', 'alu', 'fifo', 'module']));
  });
  it('colours a [source,logic] block in AsciiDoc as YAML', () => {
    const state = asciidocParser.startState!(2);
    const out: string[] = [];
    for (const line of ['[source,logic]', '----', 'parts:', '----']) {
      const stream = new StringStream(line, 2, 2);
      while (!stream.eol()) { const k = asciidocParser.token(stream, state); if (k) out.push(`${stream.current()}:${k}`); stream.start = stream.pos; }
    }
    expect(out).toContain('parts:propertyName');
  });
  for (const kind of ['markdown', 'asciidoc'] as DocKind[]) {
    it(`inserts a valid logic diagram as it stands, with no warnings (${kind})`, () => {
      const body = fillFields(templateFor(LOGIC_SPEC, kind)).split('\n').slice(kind === 'markdown' ? 1 : 2, -1).join('\n');
      const g = parseLogic(body);
      expect(g.parts.map(p => p.id)).toEqual(['a', 'b', 'sel', 'clk', 'm', 'acc', 'q']);
      expect(g.warnings).toEqual([]);
    });
  }
  it('shows a mistake as it is typed', async () => {
    const d = await diagnose(docOf(fenced('parts:\n  - { kind: and, name: g }\nwires:\n  - g -> g.zz')), 'markdown', LOGIC_SPEC);
    expect(d).toHaveLength(1);
    expect(d[0]!.message).toMatch(/no input pin "zz"/);
  });
});

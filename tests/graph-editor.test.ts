import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { CompletionContext } from '@codemirror/autocomplete';
import { StringStream } from '@codemirror/language';
import { fillFields, templateFor, diagnose, type DocKind } from '../src/client/diagramEditor.ts';
import { BLOCK_SPEC, STATE_SPEC, blockCompletion, blockContextAt, stateCompletion } from '../src/client/graphEditor.ts';
import { asciidocParser } from '../src/client/asciidoc.ts';
import { parseGraph } from '../src/shared/graph/spec.ts';

const docOf = (text: string) => EditorState.create({ doc: text }).doc;
const cursor = (marked: string) => { const pos = marked.indexOf('|'); return { doc: docOf(marked.replace('|', '')), pos }; };
const fenced = (lang: string, body: string) => `# Doc\n\n\`\`\`${lang}\n${body}\n\`\`\`\n`;
const options = (src: (k: DocKind) => ReturnType<typeof blockCompletion>, marked: string) => {
  const { doc, pos } = cursor(marked);
  const r = src('markdown')(new CompletionContext(EditorState.create({ doc }), pos, true));
  return (r as { options: Array<{ label: string }> } | null)?.options.map(o => o.label) ?? [];
};

describe('writing a block diagram or a state machine', () => {
  it('knows which settings the cursor is among, and offers the words of each', () => {
    const at = (m: string) => { const { doc, pos } = cursor(m); return blockContextAt(doc, pos, 'markdown'); };
    expect(at(fenced('block', '|'))).toMatchObject({ type: 'key', section: 'top' });
    expect(at(fenced('block', 'blocks:\n  - { name: A, | }'))).toMatchObject({ type: 'key', section: 'node' });
    expect(at(fenced('block', 'links:\n  - { from: A, | }'))).toMatchObject({ type: 'key', section: 'edge' });
    expect(options(blockCompletion, fenced('block', 'blocks:\n  - { name: A, con| }'))).toContain('contains');
    expect(options(stateCompletion, fenced('state', 'transitions:\n  - { from: A, i| }'))).toContain('in');
    expect(options(blockCompletion, fenced('block', 'direction: |'))).toEqual(['right', 'down', 'left', 'up']);
  });
  it('colours [source,block] and [source,state] blocks in AsciiDoc as YAML', () => {
    for (const lang of ['block', 'state']) {
      const state = asciidocParser.startState!(2);
      const out: string[] = [];
      for (const line of [`[source,${lang}]`, '----', 'title: X', '----']) {
        const stream = new StringStream(line, 2, 2);
        while (!stream.eol()) { const k = asciidocParser.token(stream, state); if (k) out.push(`${stream.current()}:${k}`); stream.start = stream.pos; }
      }
      expect(out, lang).toContain('title:propertyName');
    }
  });
  for (const kind of ['markdown', 'asciidoc'] as DocKind[]) {
    it(`inserts a valid block diagram and state machine as they stand (${kind})`, () => {
      const body = (spec: typeof BLOCK_SPEC) => fillFields(templateFor(spec, kind)).split('\n').slice(kind === 'markdown' ? 1 : 2, -1).join('\n');
      expect(parseGraph(body(BLOCK_SPEC), 'block').nodes.map(n => n.name)).toEqual(['CPU', 'Bus', 'Memory']);
      expect(parseGraph(body(STATE_SPEC), 'state').nodes.filter(n => n.shape === 'box').map(n => n.name)).toEqual(['Idle', 'Running', 'Error']);
    });
  }
  it('shows a mistake as it is typed', async () => {
    const d = await diagnose(docOf(fenced('state', 'states: [A]\ntransitions:\n  - A -> B')), 'markdown', STATE_SPEC);
    expect(d).toHaveLength(1);
    expect(d[0]!.message).toMatch(/there is no state "B"/);
  });
});

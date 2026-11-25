import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { StringStream } from '@codemirror/language';
import { CompletionContext } from '@codemirror/autocomplete';
import { fillFields, findBlocks, diagnose, templateFor, type DocKind } from '../src/client/diagramEditor.ts';
import { REGISTER_SPEC, registerCompletion, registerContextAt, registerParser, registerSnippetCompletion } from '../src/client/registerEditor.ts';
import { asciidocParser } from '../src/client/asciidoc.ts';
import { parseRegister } from '../src/shared/register/spec.ts';
import { keyNames } from '../src/shared/register/vocab.ts';
import { optionsFor } from '../src/client/diagramEditor.ts';

const docOf = (text: string) => EditorState.create({ doc: text }).doc;
const cursor = (marked: string) => { const pos = marked.indexOf('|'); return { doc: docOf(marked.replace('|', '')), pos }; };
const hint = (marked: string, kind: DocKind = 'markdown') => { const { doc, pos } = cursor(marked); return registerContextAt(doc, pos, kind); };
const fenced = (body: string) => '# Doc\n\n```register\n' + body + '\n```\n';

describe('colouring a register block', () => {
  it('colours keys, numbers, names of colours and strings', () => {
    const state = registerParser.startState!(2);
    const stream = new StringStream('  - { name: EN, bits: 1, color: mint, attr: "RW" }', 2, 2);
    const out: Array<[string, string]> = [];
    while (!stream.eol()) { const k = registerParser.token(stream, state); if (k) out.push([stream.current(), k]); stream.start = stream.pos; }
    const kinds = Object.fromEntries(out);
    expect(kinds.bits).toBe('propertyName');
    expect(kinds['1']).toBe('number');
    expect(kinds.mint).toBe('atom');
    expect(kinds['"RW"']).toBe('string');
  });
  it('is used for a [source,register] block in AsciiDoc', () => {
    const state = asciidocParser.startState!(2);
    const out: string[] = [];
    for (const line of ['[source,register]', '----', 'fields:', '  - { name: A, bits: 4 }', '----']) {
      const stream = new StringStream(line, 2, 2);
      while (!stream.eol()) { const k = asciidocParser.token(stream, state); if (k) out.push(`${stream.current()}:${k}`); stream.start = stream.pos; }
    }
    expect(out).toContain('fields:propertyName');
    expect(out).toContain('4:number');
    expect(out).not.toContain('fields:monospace');
  });
});

describe('what the cursor is in', () => {
  it('finds register blocks only', () => {
    const md = docOf('```timing\nsignals: []\n```\n\n```Register\nfields: []\n```\n');
    expect(findBlocks(md, 'markdown', 'register')).toHaveLength(1);
    expect(findBlocks(md, 'markdown', 'timing')).toHaveLength(1);
  });
  it('offers the keys of the top level, a field and the style, and values for a key', () => {
    expect(hint(fenced('|'))).toMatchObject({ type: 'key', section: 'top' });
    expect(hint(fenced('fields:\n  - { na|'))).toMatchObject({ type: 'key', section: 'field', partial: 'na' });
    expect(hint(fenced('fields:\n  - |'))).toMatchObject({ type: 'key', section: 'field' });
    expect(hint(fenced('style:\n  |'))).toMatchObject({ type: 'key', section: 'style' });
    expect(hint(fenced('order: ms|'))).toMatchObject({ type: 'value', key: 'order', partial: 'ms' });
    expect(hint(fenced('fields:\n  - { rotate: |'))).toMatchObject({ type: 'value', key: 'rotate' });
  });
  it('stays quiet outside a register block', () => {
    expect(hint('# Doc\n\ntext|\n')).toBeNull();
    expect(hint('```timing\n|\n```\n')).toBeNull();
  });
});

describe('completion and the template', () => {
  const options = (marked: string, explicit = false) => {
    const { doc, pos } = cursor(marked);
    const r = registerCompletion('markdown')(new CompletionContext(EditorState.create({ doc }), pos, explicit));
    return (r as { options: Array<{ label: string }> } | null)?.options.map(o => o.label) ?? [];
  };
  it('offers the settings of a field, minus those used', () => {
    const labels = options(fenced('fields:\n  - { name: A, |'));
    expect(labels).toContain('bits');
    expect(labels).not.toContain('name');
    expect(optionsFor(REGISTER_SPEC, { type: 'key', section: 'field', partial: '', used: [] }).map(o => o.label)).toEqual(keyNames('field'));
  });
  it('offers the whole block when "regis" starts a line, or "r" when asked', () => {
    const run = (marked: string, explicit = false) => {
      const { doc, pos } = cursor(marked);
      return registerSnippetCompletion('markdown')(new CompletionContext(EditorState.create({ doc }), pos, explicit)) as { options: Array<{ label: string }> } | null;
    };
    expect(run('Text.\n\nregis|')?.options[0]?.label).toBe('register');
    expect(run('Text.\n\nreg|')).toBeNull();
    expect(run('Text.\n\nr|', true)?.options[0]?.label).toBe('register');
    expect(run('Text.\n\nx|', true)).toBeNull();
  });
  for (const kind of ['markdown', 'asciidoc'] as const) {
    it(`inserts a valid register as it stands (${kind})`, () => {
      const body = fillFields(templateFor(REGISTER_SPEC, kind)).split('\n').slice(kind === 'markdown' ? 1 : 2, -1).join('\n');
      const r = parseRegister(body);
      expect(r.bits).toBe(16);
      expect(r.fields.map(f => f.name)).toEqual(['EN', 'MODE', '', 'DIV']);
    });
  }
});

describe('the live check', () => {
  it('marks the field that is wrong, with the parser\'s message', async () => {
    const text = fenced('fields:\n  - { name: A, bits: 0 }');
    const found = await diagnose(docOf(text), 'markdown', REGISTER_SPEC);
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toMatch(/whole number from 1/);
    expect(found[0]!.source).toBe('register');
    expect(await diagnose(docOf(fenced('fields:\n  - { name: A, bits: 4 }')), 'markdown', REGISTER_SPEC)).toEqual([]);
    expect(await diagnose(docOf('```timing\nsignals: nope\n```\n'), 'markdown', REGISTER_SPEC)).toEqual([]);
  });
});

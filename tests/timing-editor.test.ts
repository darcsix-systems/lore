import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { StringStream } from '@codemirror/language';
import { CompletionContext } from '@codemirror/autocomplete';
import { fillFields, optionsFor, templateFor, diagnose, findBlocks, insertionFor, type DocKind } from '../src/client/diagramEditor.ts';
import { TIMING_SPEC, timingCompletion, timingParser, timingSnippetCompletion, timingContextAt } from '../src/client/timingEditor.ts';
import { TIMELINE_SPEC } from '../src/client/timelineEditor.ts';
import { asciidocParser } from '../src/client/asciidoc.ts';
import { parseTiming } from '../src/shared/timing/spec.ts';
import { KEYS, VALUES, keyNames } from '../src/shared/timing/vocab.ts';

const docOf = (text: string) => EditorState.create({ doc: text }).doc;
const cursor = (marked: string) => { const pos = marked.indexOf('|'); return { doc: docOf(marked.replace('|', '')), pos }; };
const hint = (marked: string, kind: DocKind = 'markdown') => { const { doc, pos } = cursor(marked); return timingContextAt(doc, pos, kind); };
const fenced = (body: string) => '# Doc\n\n```timing\n' + body + '\n```\n';

/** The tokens of lines, as [text, token] pairs, carrying the colourer's state from one line to the next. */
function tokens(...lines: string[]): Array<Array<[string, string]>> {
  const state = timingParser.startState!(2);
  return lines.map(line => {
    const out: Array<[string, string]> = [];
    const stream = new StringStream(line, 2, 2);
    while (!stream.eol()) {
      const kind = timingParser.token(stream, state);
      if (kind) out.push([stream.current(), kind]);
      stream.start = stream.pos;
    }
    return out;
  });
}

describe('colouring a timing block', () => {
  it('colours keys, numbers, names and the entries of a quoted wave', () => {
    const [t] = tokens('  - { name: D, type: data, wave: "0 1 x z [ADDR] = p n . |", phase: 0.5 }');
    const kinds = Object.fromEntries(t!.map(([text, kind]) => [text, kind]));
    expect(kinds.name).toBe('propertyName');
    expect(kinds.wave).toBe('propertyName');
    expect(kinds['0']).toBe('number');
    expect(kinds.x).toBe('atom');
    expect(kinds['[ADDR]']).toBe('string');
    expect(kinds.p).toBe('keyword');
    expect(kinds['=']).toBe('operator');
    expect(kinds['0.5']).toBe('number');
  });
  it('colours a wave written without quotes, up to the end of the flow map', () => {
    const [t] = tokens('  - { name: D, wave: 0 1 . x }');
    expect(t!.filter(([, k]) => k === 'number' || k === 'atom').map(([x]) => x)).toEqual(['0', '1', 'x']);
    expect(t!.at(-1)).toEqual(['}', 'bracket']);
  });
  it('colours a wave on its own line, and goes back to ordinary colours after it', () => {
    const [a, b] = tokens('    wave: "1 0"', '    phase: 0.5');
    expect(a!.filter(([, k]) => k === 'number').map(([x]) => x)).toEqual(['1', '0']);
    expect(b![0]).toEqual(['phase', 'propertyName']);
    expect(b![2]).toEqual(['0.5', 'number']);
  });
  it('colours palette names and hex colours', () => {
    const [t] = tokens('style: { colors: { control: mint, data: "#a8d5e5" }, palette: vivid }');
    const kinds = Object.fromEntries(t!.map(([text, kind]) => [text, kind]));
    expect(kinds.mint).toBe('atom');
    expect(kinds.vivid).toBe('atom');
  });
  it('is used for a [source,timing] block in AsciiDoc', () => {
    const state = asciidocParser.startState!(2);
    const out: string[] = [];
    for (const line of ['[source,timing]', '----', 'signals:', '  - { name: A, wave: "0 1" }', '----']) {
      const stream = new StringStream(line, 2, 2);
      while (!stream.eol()) { const k = asciidocParser.token(stream, state); if (k) out.push(`${stream.current()}:${k}`); stream.start = stream.pos; }
    }
    expect(out).toContain('signals:propertyName');
    expect(out).toContain('wave:propertyName');
    expect(out).toContain('0:number');
    expect(out).not.toContain('signals:monospace');
  });
});

describe('finding timing blocks', () => {
  it('finds timing blocks only, in Markdown and AsciiDoc', () => {
    const md = docOf('# D\n\n```timeline\nrows: []\n```\n\n```Timing\nsignals: []\n```\n');
    expect(findBlocks(md, 'markdown', 'timing')).toEqual([{ open: 7, first: 8, last: 8, closed: true }]);
    expect(findBlocks(md, 'markdown', 'timeline')).toHaveLength(1);
    const ad = docOf('= D\n\n[source,timing]\n----\nsignals: []\n----\n');
    expect(findBlocks(ad, 'asciidoc', 'timing')).toHaveLength(1);
    expect(findBlocks(ad, 'asciidoc', 'timeline')).toHaveLength(0);
  });
});

describe('what the cursor is in', () => {
  it('offers the keys of the top level, a signal, an arrow, a region and the style', () => {
    expect(hint(fenced('|'))).toMatchObject({ type: 'key', section: 'top' });
    expect(hint(fenced('signals:\n  - |'))).toMatchObject({ type: 'key', section: 'signal' });
    expect(hint(fenced('arrows:\n  - { fr|'))).toMatchObject({ type: 'key', section: 'arrow', partial: 'fr' });
    expect(hint(fenced('regions:\n  - { from: 1, |'))).toMatchObject({ type: 'key', section: 'region', used: ['from'] });
    expect(hint(fenced('style:\n  |'))).toMatchObject({ type: 'key', section: 'style' });
    expect(hint(fenced('legend:\n  - { mark: true, t|'))).toMatchObject({ type: 'key', section: 'legend' });
  });
  it('knows a signal inside a group', () => {
    expect(hint(fenced('signals:\n  - group: Bus\n    signals:\n      - { |'))).toMatchObject({ type: 'key', section: 'signal' });
  });
  it('offers values for the key being typed', () => {
    expect(hint(fenced('style:\n  palette: |'))).toMatchObject({ type: 'value', key: 'palette' });
    expect(hint(fenced('grid: fu|'))).toMatchObject({ type: 'value', key: 'grid', partial: 'fu' });
    expect(hint(fenced('arrows:\n  - { kind: |'))).toMatchObject({ type: 'value', key: 'kind' });
  });
  it('stays quiet outside a timing block and inside a timeline block', () => {
    expect(hint('# Doc\n\ntext|\n')).toBeNull();
    expect(hint('```timeline\n|\n```\n')).toBeNull();
  });
});

describe('completion', () => {
  const options = (marked: string, explicit = false) => {
    const { doc, pos } = cursor(marked);
    const state = EditorState.create({ doc });
    const r = timingCompletion('markdown')(new CompletionContext(state, pos, explicit));
    return (r as { options: Array<{ label: string }> } | null)?.options.map(o => o.label) ?? [];
  };
  it('offers the settings of a signal, with group among them, and not the ones already used', () => {
    const labels = options(fenced('signals:\n  - { name: A, |'));
    expect(labels).toContain('wave');
    expect(labels).not.toContain('name');
    expect(options(fenced('signals:\n  - |'))).toContain('group');
  });
  it('offers palette names for a colour', () => {
    expect(options(fenced('signals:\n  - { name: A, wave: "0", color: |'), true)).toEqual(expect.arrayContaining(['sky', 'mint', 'rose']));
  });
  it('has a line of help for every key and for every value', () => {
    for (const section of Object.keys(KEYS) as Array<keyof typeof KEYS>) for (const k of KEYS[section]) expect(k.doc.length, `${section}.${k.word}`).toBeGreaterThan(10);
    for (const [key, words] of Object.entries(VALUES)) for (const w of words) expect(w.doc.length, `${key}.${w.word}`).toBeGreaterThan(3);
    expect(keyNames('style')).toContain('arrow-width');
  });
  it('offers the whole block when "timin" starts a line, and not in the middle of a paragraph', () => {
    const run = (marked: string, explicit = false) => {
      const { doc, pos } = cursor(marked);
      return timingSnippetCompletion('markdown')(new CompletionContext(EditorState.create({ doc }), pos, explicit)) as { options: Array<{ label: string }> } | null;
    };
    expect(run('Text.\n\ntimin|')?.options[0]?.label).toBe('timing');
    expect(run('Text.\n\ntim|')).toBeNull();
    expect(run('Some words\ntimin|')).toBeNull();
    expect(run('Text.\n\nt|', true)?.options[0]?.label).toBe('timing');
    expect(run('Text.\n\nx|', true)).toBeNull();
  });
});

describe('the template', () => {
  for (const kind of ['markdown', 'asciidoc'] as const) {
    it(`is a valid timing diagram as it stands (${kind})`, () => {
      const text = fillFields(templateFor(TIMING_SPEC, kind));
      const body = text.split('\n').slice(kind === 'markdown' ? 1 : 2, -1).join('\n');
      const t = parseTiming(body);
      expect(t.signals.map(s => s.name)).toEqual(['clk', 'psel', 'paddr', 'pready']);
      expect(t.arrows).toHaveLength(1);
    });
  }
  it('is placed apart from the text around it', () => {
    const doc = docOf('Para text\nmore');
    const at = insertionFor(TIMING_SPEC, doc, 3, 'markdown');
    expect(at.template.startsWith('\n\n```timing')).toBe(true);
  });
});

describe('the live check', () => {
  it('marks the entry that is wrong, with the parser\'s own message', async () => {
    const text = fenced('signals:\n  - { name: A, wave: "0 q" }');
    const found = await diagnose(docOf(text), 'markdown', TIMING_SPEC);
    expect(found).toHaveLength(1);
    expect(found[0]!.message).toMatch(/"q" is not a wave entry/);
    expect(found[0]!.source).toBe('timing');
    expect(text.slice(found[0]!.from, found[0]!.to)).toBe('"0 q"');            // the wave itself
  });
  it('finds nothing wrong with a good block, or with a timeline when asked about timing', async () => {
    expect(await diagnose(docOf(fenced('signals:\n  - { name: A, wave: "0 1" }')), 'markdown', TIMING_SPEC)).toEqual([]);
    expect(await diagnose(docOf('```timeline\nrows: nope\n```\n'), 'markdown', TIMING_SPEC)).toEqual([]);
    expect((await diagnose(docOf('```timeline\nrows: nope\n```\n'), 'markdown', TIMELINE_SPEC)).length).toBe(1);
  });
  it('lists the keys of a section the same way the parser does', () => {
    expect(optionsFor(TIMING_SPEC, { type: 'key', section: 'signal', partial: '', used: [] }).map(o => o.label)).toEqual([...keyNames('signal'), 'group']);
  });
});

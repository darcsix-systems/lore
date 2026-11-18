import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { StringStream } from '@codemirror/language';
import { CompletionContext } from '@codemirror/autocomplete';
import {
  contextAt, diagnoseTimelines, findTimelineBlocks, fillFields, insertionFor, isTimelineInfo, optionsFor, TEMPLATE, templateText, timelineCompletion, timelineParser, timelineSnippetCompletion,
  type DocKind, type Hint,
} from '../src/client/timelineEditor.ts';
import { asciidocParser } from '../src/client/asciidoc.ts';
import { parseTimeline, TimelineError } from '../src/shared/timeline/spec.ts';
import { KEYS, VALUES, keyNames } from '../src/shared/timeline/vocab.ts';

const docOf = (text: string) => EditorState.create({ doc: text }).doc;
/** `|` marks the cursor. */
const cursor = (marked: string) => { const pos = marked.indexOf('|'); return { doc: docOf(marked.replace('|', '')), pos }; };
const hint = (marked: string, kind: DocKind = 'markdown') => { const { doc, pos } = cursor(marked); return contextAt(doc, pos, kind); };
const fenced = (body: string) => '# Doc\n\n```timeline\n' + body + '\n```\n';

/** The tokens of one line, as [text, token] pairs, leaving out the spaces and untagged text. */
function tokens(line: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  const stream = new StringStream(line, 2, 2);
  while (!stream.eol()) {
    const kind = timelineParser.token(stream, null);
    if (kind) out.push([stream.current(), kind]);
    stream.start = stream.pos;
  }
  return out;
}

describe('colours for a timeline', () => {
  it('colours keys, dates, lengths, symbols and brackets', () => {
    expect(tokens('  - { name: Tape-out, end: 2026-09-30, margin: -1w/+3w, symbol: flag }')).toEqual([
      ['-', 'list'], ['{', 'bracket'], ['name', 'propertyName'], [':', 'punctuation'], [',', 'punctuation'],
      ['end', 'propertyName'], [':', 'punctuation'], ['2026-09-30', 'number'], [',', 'punctuation'],
      ['margin', 'propertyName'], [':', 'punctuation'], ['-1w/+3w', 'number'], [',', 'punctuation'],
      ['symbol', 'propertyName'], [':', 'punctuation'], ['flag', 'atom'], ['}', 'bracket'],
    ]);
  });
  it('knows the ways to write a date', () => {
    for (const d of ['2026', '2026-03', '2026-Q2', '2026Q2', '2026-03-14']) expect(tokens(`start: ${d}`)[2], d).toEqual([d, 'number']);
  });
  it('knows lengths and margins', () => {
    for (const m of ['2w', '±3d', '10d', '4m', '1y', '2w/6w', '-1w/+3w']) expect(tokens(`margin: ${m}`)[2], m).toEqual([m, 'number']);
  });
  it('colours comments, strings, ranges and units', () => {
    expect(tokens('# a note')).toEqual([['# a note', 'comment']]);
    expect(tokens('title: "A: B"').at(-1)).toEqual(['"A: B"', 'string']);
    expect(tokens('range: 2026-01 .. 2027-06').map(t => t[1])).toEqual(['propertyName', 'punctuation', 'number', 'operator', 'number']);
    expect(tokens('labels: [month, year]').filter(t => t[1] === 'atom').map(t => t[0])).toEqual(['month', 'year']);
  });
  it('leaves ordinary words alone', () => {
    expect(tokens('name: Spec freeze')).toEqual([['name', 'propertyName'], [':', 'punctuation']]);
  });
});

describe('colours inside an AsciiDoc timeline block', () => {
  /** Runs the AsciiDoc colourer over lines and gives the token kinds of each. */
  function run(lines: string[]) {
    const state = asciidocParser.startState!(2);
    return lines.map(line => {
      const out: Array<[string, string]> = [];
      const stream = new StringStream(line, 2, 2);
      while (!stream.eol()) {
        const kind = asciidocParser.token(stream, state);
        if (kind) out.push([stream.current(), kind]);
        stream.start = stream.pos;
      }
      return out;
    });
  }
  it('colours the YAML of a [source,timeline] block, and not the YAML of other blocks', () => {
    const r = run(['[source,timeline]', '----', 'end: 2026-09', '----', '', '[source,yaml]', '----', 'end: 2026-09', '----']);
    expect(r[2]).toEqual([['end', 'propertyName'], [':', 'punctuation'], ['2026-09', 'number']]);
    expect(r[3]).toEqual([['----', 'contentSeparator']]);
    expect(r[7]).toEqual([['end: 2026-09', 'monospace']]);
  });
  it('keeps the block through a title or another attribute line', () => {
    const r = run(['.Plan', '[source,timeline]', '[#plan]', '----', 'id: x', '----']);
    expect(r[4]![0]).toEqual(['id', 'propertyName']);
  });
  it('returns to AsciiDoc after the block, and does not carry the timeline over to the next block', () => {
    const r = run(['[source,timeline]', '----', 'id: x', '----', '', '----', 'id: x', '----', '= Title']);
    expect(r[6]).toEqual([['id: x', 'monospace']]);
    expect(r[8]![0]![1]).toBe('heading1');
  });
  it('agrees with the block finder that a blank line between the attribute line and the block is allowed', () => {
    const r = run(['[source,timeline]', '', '----', 'id: x', '----']);
    expect(r[3]).toEqual([['id', 'propertyName'], [':', 'punctuation'], ['x', null as never]].filter(t => t[1]));
  });
  it('needs the line directly above: a paragraph in between cancels it', () => {
    const r = run(['[source,timeline]', 'some text', '----', 'id: x', '----']);
    expect(r[3]).toEqual([['id: x', 'monospace']]);
  });
});

describe('finding timeline blocks', () => {
  const blocks = (text: string, kind: DocKind = 'markdown') => findTimelineBlocks(docOf(text), kind);
  it('finds fenced blocks in Markdown, with their lines', () => {
    expect(blocks('# T\n\n```timeline\nrows: []\n```\n\ntext\n\n~~~timeline\nid: a\n~~~\n')).toEqual([
      { open: 3, first: 4, last: 4, closed: true }, { open: 9, first: 10, last: 10, closed: true },
    ]);
  });
  it('takes an unfinished block to the end of the document', () => {
    expect(blocks('```timeline\nrows:\n  - label: a\n')).toEqual([{ open: 1, first: 2, last: 4, closed: false }]);
  });
  it('is not fooled by a longer fence, another language, or the word in text', () => {
    expect(blocks('````md\n```timeline\nx: 1\n```\n````\n')).toEqual([]);
    expect(blocks('```yaml\nrows: []\n```\n\nA timeline is nice.\n')).toEqual([]);
    expect(blocks('````timeline\na: 1\n```\nstill inside\n````\n')).toEqual([{ open: 1, first: 2, last: 4, closed: true }]);
  });
  it('does not treat a Markdown rule of dashes as an AsciiDoc block', () => {
    expect(blocks('[source,timeline]\n----\nrows: []\n----\n')).toEqual([]);
  });
  it('finds [source,timeline] blocks in AsciiDoc, through titles and attributes', () => {
    const adoc = '= T\n\n.Plan\n[source,timeline]\n[#x]\n----\nrows: []\n----\n\n[source,python]\n----\nprint(1)\n----\n';
    expect(blocks(adoc, 'asciidoc')).toEqual([{ open: 6, first: 7, last: 7, closed: true }]);
  });
  it('does not take a plain listing for a timeline', () => {
    expect(blocks('----\nrows: []\n----\n', 'asciidoc')).toEqual([]);
    expect(blocks('[source,timeline]\nsome text\n----\nrows: []\n----\n', 'asciidoc')).toEqual([]);     // a paragraph in between cancels it
  });
});

describe('which fences are timelines', () => {
  it('follows the server: the first word of the info string is "timeline", in any case', () => {
    for (const info of ['timeline', 'Timeline', 'TIMELINE', 'timeline title=x', '  timeline']) expect(isTimelineInfo(info), info).toBe(true);
    for (const info of ['', 'timeline-notes', 'timeline.yaml', 'timeline{.x}', 'timelines', 'yaml timeline', 'mermaid']) expect(isTimelineInfo(info), info).toBe(false);
  });
  it('is used for the blocks the editor helps with', () => {
    const found = (info: string) => findTimelineBlocks(docOf('```' + info + '\nrows: []\n```\n'), 'markdown').length;
    expect([found('timeline'), found('Timeline'), found('timeline title=x'), found('timeline-notes'), found('timeline{.x}')]).toEqual([1, 1, 1, 0, 0]);
  });
  it('lets a blank line sit between [source,timeline] and its block, as Asciidoctor does', () => {
    const blocks = findTimelineBlocks(docOf('[source,timeline]\n\n----\nrows: []\n----\n'), 'asciidoc');
    expect(blocks).toEqual([{ open: 3, first: 4, last: 4, closed: true }]);
  });
  it('reads a document once per version, and gives the same answer', () => {
    const doc = docOf(fenced('rows: []'));
    expect(findTimelineBlocks(doc, 'markdown')).toBe(findTimelineBlocks(doc, 'markdown'));
    expect(findTimelineBlocks(doc, 'asciidoc')).not.toBe(findTimelineBlocks(doc, 'markdown'));
  });
});

describe('what the cursor is in', () => {
  const key = (section: string, partial = '', used: string[] = []): Hint => ({ type: 'key', section: section as never, partial, used });
  const value = (k: string, partial = ''): Hint => ({ type: 'value', key: k, partial });

  it('is nothing outside a timeline block, in the fences, or in a comment or string', () => {
    expect(hint('# T\n\ntitle: x|\n')).toBeNull();
    expect(hint('```timeline|\nrows: []\n```\n')).toBeNull();
    expect(hint('```timeline\nrows: []\n```|\n')).toBeNull();
    expect(hint(fenced('title: x # note: sym|'))).toBeNull();
    expect(hint(fenced('title: "a: |'))).toBeNull();
  });
  it('offers the top-level keys at the start of a line', () => {
    expect(hint(fenced('|'))).toEqual(key('top'));
    expect(hint(fenced('ti|'))).toEqual(key('top', 'ti'));
    expect(hint(fenced('title: x\n|'))).toEqual(key('top'));
  });
  it('knows rows, phases, milestones and axis from where they sit', () => {
    const base = 'rows:\n  - label: a\n    phases:\n      - { name: A, end: 2026 }\n    milestones:\n      - { name: M, date: 2026 }\n';
    expect(hint(fenced('rows:\n  - |'))).toEqual(key('row'));
    expect(hint(fenced('rows:\n  - label: a\n    |'))).toEqual(key('row'));
    expect(hint(fenced('rows:\n  - label: a\n    sta|'))).toEqual(key('row', 'sta'));
    expect(hint(fenced('rows:\n  - label: a\n    phases:\n      - |'))).toEqual(key('phase'));
    expect(hint(fenced('rows:\n  - label: a\n    phases:\n      - name: A\n        |'))).toEqual(key('phase'));
    expect(hint(fenced(base + '    milestones:\n      - |'))).toEqual(key('milestone'));
    expect(hint(fenced('axis:\n  |'))).toEqual(key('axis'));
    expect(hint(fenced('range:\n  |'))).toEqual(key('range'));
  });
  it('knows a row\'s keys after its sections, not the section above', () => {
    expect(hint(fenced('rows:\n  - label: a\n    phases:\n      - { name: A, end: 2026 }\n    |'))).toEqual(key('row'));
  });
  it('works inside braces, and leaves out keys already written there', () => {
    expect(hint(fenced('rows:\n  - phases:\n      - { na|'))).toEqual(key('phase', 'na'));
    expect(hint(fenced('rows:\n  - phases:\n      - { name: A, |'))).toEqual(key('phase', '', ['name']));
    expect(hint(fenced('rows:\n  - milestones: [{ name: A, |'))).toEqual(key('milestone', '', ['name']));
    expect(hint(fenced('rows:\n  - phases: [{ name: A, end: 2026-01, mar|'))).toEqual(key('phase', 'mar', ['name', 'end']));
    expect(hint(fenced('axis: { |'))).toEqual(key('axis'));
    expect(hint(fenced('axis: { unit: month, la|'))).toEqual(key('axis', 'la', ['unit']));
  });
  it('gives every item of a one-line flow list the keys of its kind, not just the first', () => {
    expect(hint(fenced('rows:\n  - phases: [{ name: A, end: 2026 }, { na|'))).toEqual(key('phase', 'na'));
    expect(hint(fenced('rows:\n  - phases: [ { name: A, end: 2026 }, { name: B, end: 2027 }, { |'))).toEqual(key('phase'));
    expect(hint(fenced('rows:\n  - milestones: [{ name: M, date: 2026 }, { name: N, |'))).toEqual(key('milestone', '', ['name']));
    expect(hint(fenced('rows:\n  - phases: [{ name: A }, { name: B, margin: |'))).toEqual(value('margin'));
    expect(hint(fenced('axis: { labels: [month, ye|'))).toEqual(value('labels', 'ye'));
  });
  it('has nothing to complete once a space follows the word', () => {
    expect(hint(fenced('rows:\n  - phases: [{ name: A, mar |'))).toBeNull();
    expect(hint(fenced('rows:\n  - phases: [{ name: A, |'))).toEqual(key('phase', '', ['name']));
  });
  it('knows the key whose value is being written', () => {
    expect(hint(fenced('rows:\n  - milestones:\n      - symbol: |'))).toEqual(value('symbol'));
    expect(hint(fenced('rows:\n  - milestones:\n      - symbol: fl|'))).toEqual(value('symbol', 'fl'));
    expect(hint(fenced('axis:\n  format: lo|'))).toEqual(value('format', 'lo'));
    expect(hint(fenced('rows:\n  - phases: [{ name: A, margin: |'))).toEqual(value('margin'));
    expect(hint(fenced('axis: { unit: mo|'))).toEqual(value('unit', 'mo'));
    expect(hint(fenced('axis: { labels: [month, |'))).toEqual(value('labels'));
    expect(hint(fenced('axis: { labels: [month, ye|'))).toEqual(value('labels', 'ye'));
  });
  it('stays quiet when a value is finished, or is free text', () => {
    expect(hint(fenced('title: My plan |'))).toBeNull();
    expect(hint(fenced('axis: { unit: month |'))).toBeNull();
  });
  it('works the same in AsciiDoc', () => {
    const { doc, pos } = cursor('[source,timeline]\n----\nrows:\n  - milestones:\n      - { name: A, sym|\n----\n');
    expect(contextAt(doc, pos, 'asciidoc')).toEqual(key('milestone', 'sym', ['name']));
  });
});

describe('completion', () => {
  afterEach(() => vi.useRealTimers());
  const complete = (marked: string, kind: DocKind = 'markdown', explicit = false) => {
    const { doc, pos } = cursor(marked);
    const state = EditorState.create({ doc });
    return timelineCompletion(kind)(new CompletionContext(state, pos, explicit)) as ReturnType<typeof timelineCompletion> extends (c: never) => infer R ? R : never;
  };
  const labels = (r: any) => r.options.map((o: { label: string }) => o.label);

  it('offers the milestone symbols after "symbol:", and replaces what is typed', () => {
    const r: any = complete(fenced('rows:\n  - milestones:\n      - { name: A, date: 2026, symbol: fl|'));
    expect(labels(r)).toEqual(['diamond', 'circle', 'triangle', 'flag', 'star']);
    const { doc, pos } = cursor(fenced('rows:\n  - milestones:\n      - { name: A, date: 2026, symbol: fl|'));
    expect(doc.sliceString(r.from, pos)).toBe('fl');
  });
  it('offers the keys that fit, written ready to give a value', () => {
    const r: any = complete(fenced('rows:\n  - phases:\n      - { name: A, |'));
    expect(labels(r)).toEqual(['id', 'start', 'end', 'duration', 'margin', 'type', 'color']);          // not `name`: already there
    expect(r.options.find((o: any) => o.label === 'end').apply).toBe('end: ');
    expect(r.options.every((o: any) => typeof o.info === 'string' && o.info.length > 10)).toBe(true);   // each has a line of help
  });
  it('replaces all of a key being renamed, and adds no second colon', () => {
    const r: any = complete(fenced('rows:\n  - phases:\n      - na|me: Foo'));
    const { doc, pos } = cursor(fenced('rows:\n  - phases:\n      - na|me: Foo'));
    expect(doc.sliceString(r.from, r.to)).toBe('name');                         // the whole word, not just what is left of the cursor
    expect(r.options.find((o: any) => o.label === 'name').apply).toBe('name');   // the colon is already there
    const fresh: any = complete(fenced('rows:\n  - phases:\n      - na|'));
    expect(fresh.options.find((o: any) => o.label === 'name').apply).toBe('name: ');
    expect(fresh.to).toBe(pos);
  });
  it('replaces all of a value being changed', () => {
    const { doc } = cursor(fenced('axis: { unit: mo|nth }'));
    const r: any = complete(fenced('axis: { unit: mo|nth }'));
    expect(doc.sliceString(r.from, r.to)).toBe('month');
  });
  it('offers units for the axis, lengths for a margin, and the eight colours', () => {
    expect(labels(complete(fenced('axis: { unit: |'), 'markdown', true))).toEqual(['auto', 'day', 'week', 'month', 'quarter', 'year']);
    expect(labels(complete(fenced('axis: { labels: [month, |'), 'markdown', true))).toEqual(['day', 'week', 'month', 'quarter', 'year']);
    expect(labels(complete(fenced('rows:\n  - phases: [{ name: A, margin: |'), 'markdown', true))).toContain('-1w/+3w');
    const colours: any = complete(fenced('rows:\n  - phases: [{ name: A, color: |'), 'markdown', true);
    expect(colours.options.map((o: any) => `${o.label} ${o.detail}`)).toEqual(['0 indigo', '1 teal', '2 amber', '3 rose', '4 green', '5 violet', '6 sky', '7 slate']);
  });
  it('offers today, this month, quarter and year for a date, from the clock', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 17, 9, 0));           // 17 November 2026, local time
    const r: any = complete(fenced('rows:\n  - milestones:\n      - { name: A, date: |'), 'markdown', true);
    expect(r.options.map((o: any) => [o.label, o.detail])).toEqual([['2026-11-17', 'today'], ['2026-11', 'this month'], ['2026-Q4', 'this quarter'], ['2026', 'this year']]);
    expect(labels(complete(fenced('today: |'), 'markdown', true))).toEqual(['true', '2026-11-17', '2026-11', '2026-Q4', '2026']);
  });
  it('does nothing outside a timeline block, or for free text such as a name', () => {
    expect(complete('# T\n\naxis: { unit: |', 'markdown', true)).toBeNull();
    expect(complete(fenced('rows:\n  - label: |'), 'markdown', true)).toBeNull();
    expect(complete(fenced('title: |'), 'markdown', true)).toBeNull();
  });
  it('does not pop up on a bare colon for a value it knows nothing about', () => {
    expect(complete(fenced('rows:\n  - milestones: [{ name: |'))).toBeNull();
  });
  it('offers the whole block when "timel" is typed at the start of a line, and not for "time"', () => {
    const snip = (marked: string, explicit = false) => {
      const { doc, pos } = cursor(marked);
      return timelineSnippetCompletion('markdown')(new CompletionContext(EditorState.create({ doc }), pos, explicit)) as any;
    };
    expect(snip('Intro\n\ntimel|')?.options[0].label).toBe('timeline');
    expect(snip('Intro\n\ntime|')).toBeNull();                           // ordinary prose, left alone
    expect(snip('Intro\n\ntime|', true)?.options[0].label).toBe('timeline');   // unless asked with Ctrl+Space
    expect(snip('Some timeline text|')).toBeNull();                      // only at the start of a line
    expect(snip('A long line that wraps and the next one is about a\ntimel|')).toBeNull();   // a line that continues a paragraph
    expect(snip('A long line\ntimel|', true)?.options[0].label).toBe('timeline');            // unless asked
    expect(snip('timel|')?.options[0].label).toBe('timeline');                                // the first line of a document
    expect(snip('Intro\n\ntimel|')?.options[0].label).toBe('timeline');
    expect(snip('```timeline\ntimel|\n```')).toBeNull();                 // not inside a block
    const r = snip('Intro\n\n   timel|');
    expect(r.from).toBe('Intro\n\n   '.length);
  });
  it('only offers keys the parser accepts, and the parser accepts every key offered', () => {
    // A key added to the parser but not to the help, or the other way, is caught here.
    const probe: Record<keyof typeof KEYS, (k: string) => string> = {
      top: k => `${k}: 1\nrows:\n  - label: a`,
      row: k => `rows:\n  - ${k}: 1`,
      phase: k => `rows:\n  - phases: [{ ${k}: 1 }]`,
      milestone: k => `rows:\n  - milestones: [{ ${k}: 1 }]`,
      axis: k => `axis: { ${k}: 1 }\nrows:\n  - label: a`,
      range: k => `range: { ${k}: 1 }\nrows:\n  - label: a`,
    };
    const message = (src: string) => { try { parseTimeline(src); return ''; } catch (e) { return (e as Error).message; } };
    for (const section of Object.keys(KEYS) as Array<keyof typeof KEYS>) {
      expect(keyNames(section).length).toBeGreaterThan(0);
      for (const k of keyNames(section)) expect(message(probe[section](k)), `${section}.${k}`).not.toMatch(/Unknown key/);
      expect(message(probe[section]('bogus')), section).toMatch(/Unknown key "bogus"/);
      expect(KEYS[section].every(k => k.doc.length > 10), section).toBe(true);
    }
    for (const [k, words] of Object.entries(VALUES)) expect(words.length, k).toBeGreaterThan(0);
  });
});

describe('the template', () => {
  it('is a valid timeline once its fields are filled in, in both formats', () => {
    for (const kind of ['markdown', 'asciidoc'] as const) {
      const text = templateText(kind);
      expect(text, kind).not.toMatch(/\$\{/);
      const body = text.split('\n').filter(l => !/^(```|\[source|----)/.test(l)).join('\n');
      expect(() => parseTimeline(body), kind).not.toThrow();
    }
  });
  it('is found by the block finder, so it is checked and completed as soon as it is inserted', () => {
    expect(findTimelineBlocks(docOf(templateText('markdown')), 'markdown')).toHaveLength(1);
    expect(findTimelineBlocks(docOf(templateText('asciidoc')), 'asciidoc')).toHaveLength(1);
  });
});

describe('where the template goes', () => {
  /** What the document reads like after inserting at the `|`, with the template's fields filled in. */
  const inserted = (marked: string, kind: DocKind = 'asciidoc') => {
    const { doc, pos } = cursor(marked);
    const at = insertionFor(doc, pos, kind);
    return doc.sliceString(0, at.from) + fillFields(at.template) + doc.sliceString(at.to);
  };
  const block = fillFields(TEMPLATE.asciidoc);
  it('stands apart from the paragraph above it: on an empty line, with a blank line between', () => {
    // The empty line is where the block goes, with one blank line kept above it.
    expect(inserted('First paragraph.\n|\n\nSecond.\n')).toBe(`First paragraph.\n\n${block}\n\n\nSecond.\n`);
    expect(findTimelineBlocks(docOf(inserted('First paragraph.\n|\n\nSecond.\n')), 'asciidoc')).toHaveLength(1);
  });
  it('goes below the line when the cursor is on text, with a blank line above and below', () => {
    expect(inserted('First paragraph.|\nSecond.\n')).toBe(`First paragraph.\n\n${block}\n\nSecond.\n`);
  });
  it('does not add a blank line when there already is one, or at the top of the document', () => {
    expect(inserted('Intro\n\n|\n')).toBe(`Intro\n\n${block}\n\n`);
    expect(inserted('|')).toBe(`${block}\n`);
    expect(inserted('|\nText\n')).toBe(`${block}\n\nText\n`);
  });
  it('works for Markdown too, and always gives a block the editor can find', () => {
    for (const marked of ['Para|\n', 'Para\n|\n', 'Para\n\n|\n', '|', '# T\n\n- item|\n']) {
      expect(findTimelineBlocks(docOf(inserted(marked, 'markdown')), 'markdown'), marked).toHaveLength(1);
      expect(findTimelineBlocks(docOf(inserted(marked, 'asciidoc')), 'asciidoc'), marked).toHaveLength(1);
    }
  });
});

describe('the live check', () => {
  it('marks nothing for a good timeline, or an empty block', async () => {
    expect(await diagnoseTimelines(docOf(fenced('rows:\n  - milestones: [{ name: A, date: 2026-01 }]')), 'markdown')).toEqual([]);
    expect(await diagnoseTimelines(docOf('```timeline\n```\n'), 'markdown')).toEqual([]);
    expect(await diagnoseTimelines(docOf('# no timeline here'), 'markdown')).toEqual([]);
  });
  it('marks the text a mistake is about', async () => {
    const text = fenced('rows:\n  - label: a\n    phasez: []');
    const [d] = await diagnoseTimelines(docOf(text), 'markdown');
    expect(text.slice(d!.from, d!.to)).toBe('phasez');
    expect(d!.severity).toBe('error');
    expect(d!.message).toMatch(/Unknown key "phasez"/);
    const bad = fenced('rows:\n  - start: 2026-01\n    phases:\n      - { name: A, end: soon }');
    const [e] = await diagnoseTimelines(docOf(bad), 'markdown');
    expect(bad.slice(e!.from, e!.to)).toBe('soon');
  });
  it('marks one line of a long item, not the whole block', async () => {
    const text = fenced('rows:\n  - start: 2026-05\n    phases:\n      - name: A\n        end: 2026-02\n');
    const [d] = await diagnoseTimelines(docOf(text), 'markdown');
    expect(text.slice(d!.from, d!.to)).toBe('name: A');
  });
  it('marks the line of a YAML syntax error, and checks each block on its own', async () => {
    const text = fenced('rows: [') + '\n' + fenced('rows:\n  - phasez: 1');
    const found = await diagnoseTimelines(docOf(text), 'markdown');
    expect(found).toHaveLength(2);
    expect(found[0]!.from).toBeLessThan(found[1]!.from);
  });
  it('works in AsciiDoc, and where the block is unfinished', async () => {
    const text = '[source,timeline]\n----\nrows:\n  - phasez: []\n----\n';
    const [d] = await diagnoseTimelines(docOf(text), 'asciidoc');
    expect(text.slice(d!.from, d!.to)).toBe('phasez');
    expect(await diagnoseTimelines(docOf('```timeline\nrows:\n  - phasez: []'), 'markdown')).toHaveLength(1);
  });
  it('never marks an empty range, or more than one line', async () => {
    for (const body of ['rows: nope', 'title: x', 'rows:\n  - label: a\n    start: x\n    phases: [{ name: A, end: 2026 }]', 'range: 2027 .. 2026\nrows:\n  - label: a']) {
      for (const d of await diagnoseTimelines(docOf(fenced(body)), 'markdown')) {
        expect(d.to).toBeGreaterThan(d.from);
        expect(fenced(body).slice(d.from, d.to)).not.toContain('\n');
      }
    }
  });
});

describe('where the parser puts a mistake', () => {
  const where = (src: string) => {
    try { parseTimeline(src); return null; } catch (e) { const t = e as TimelineError; return { text: src.slice(t.range![0], t.range![1]), line: t.line }; }
  };
  it('names the text and the line', () => {
    expect(where('title: x\nrows:\n  - label: a\n    phasez: []\n')).toEqual({ text: 'phasez', line: 4 });
    expect(where('rows:\n  - start: 2026-01\n    phases:\n      - { name: A, end: 2026-02 }\n      - { name: B, end: soon }\n')).toEqual({ text: 'soon', line: 5 });
    expect(where('rows:\n  - milestones: [{ name: M, date: 2026-01-01, symbol: heart }]\n')).toEqual({ text: 'heart', line: 2 });
    expect(where('axis:\n  unit: fortnight\nrows:\n  - label: x\n')).toEqual({ text: 'fortnight', line: 2 });
  });
  it('falls back to the nearest thing that exists when the field is missing', () => {
    const w = where('title: only a title\n');
    expect(w!.line).toBe(1);
  });
  it('keeps the line the YAML parser gave for a syntax error', () => {
    try { parseTimeline('title: ok\nrows: [\n  - a: b: c\n'); expect.unreachable(); } catch (e) { expect((e as TimelineError).range).toBeUndefined(); expect((e as TimelineError).line).toBeGreaterThan(0); }
  });
});

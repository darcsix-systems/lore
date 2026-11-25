// Help for writing a `timeline` block in the editor: colours, completion, a template to insert and a live check. The
// machinery is in diagramEditor.ts, shared with `timing`; this file says what a timeline is.
import { StreamLanguage, type StreamParser } from '@codemirror/language';
import type { CompletionSource } from '@codemirror/autocomplete';
import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { TimelineError as TimelineErrorType } from '../shared/timeline/spec.ts';
import { DATE_KEYS, FORMATS, GRIDLINES, KEYS, SYMBOLS, VALUES, WEEK_STARTS } from '../shared/timeline/vocab.ts';
import {
  completion, contextAt as contextIn, diagnose, fillFields, findBlocks, insertDiagram, insertionFor as insertionIn, isInfo, optionsFor as optionsIn,
  snippetCompletion, templateFor, templateText as templateTextFor, diagramLinter, type DiagramSpec, type DocKind, type Hint,
} from './diagramEditor.ts';

export type { Block, DocKind, Hint } from './diagramEditor.ts';
export { fillFields };

// ---- colours -----------------------------------------------------------------------------------------------

const WORDS = new Set<string>([
  ...SYMBOLS, ...FORMATS, ...GRIDLINES, ...WEEK_STARTS,
  'auto', 'day', 'week', 'month', 'quarter', 'year', 'days', 'weeks', 'months', 'quarters', 'years', 'true', 'false', 'null',
]);

/** A small colourer for the YAML of a timeline: keys, dates, lengths, symbols, strings, brackets, comments. */
export const timelineParser: StreamParser<null> = {
  name: 'timeline',
  startState: () => null,
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.peek() === '#') { stream.skipToEnd(); return 'comment'; }
    if (stream.match(/^-(?=\s|$)/)) return 'list';
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^'(?:[^']|'')*'?/)) return 'string';
    if (stream.match(/^[{}[\]]/)) return 'bracket';
    if (stream.match(/^,/)) return 'punctuation';
    if (stream.match(/^\.\./)) return 'operator';
    if (stream.match(/^[A-Za-z][\w-]*(?=:(?:\s|$))/)) return 'propertyName';
    if (stream.match(/^:(?=\s|$)/)) return 'punctuation';
    if (stream.match(/^[+\-±]?\d+[dwmy](?:\s*\/\s*[+\-±]?\d+[dwmy])?(?!\w)/i)) return 'number';         // 2w, -1w/+3w
    if (stream.match(/^\d{4}(?:-?Q[1-4]|-\d{2}(?:-\d{2})?)?(?![\w-])/i)) return 'number';                  // 2026, 2026-03, 2026-Q2, 2026-03-14
    if (stream.match(/^[+-]?\d+(?:\.\d+)?(?!\w)/)) return 'number';
    const word = stream.match(/^[A-Za-z][\w-]*/) as RegExpMatchArray | null;
    if (word) return WORDS.has(word[0].toLowerCase()) ? 'atom' : null;
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: '#' } },
};

export const timelineLanguage = StreamLanguage.define(timelineParser);

// ---- what a timeline is ------------------------------------------------------------------------------------

const BODY = `title: \${1:Programme name}
rows:
  - label: \${2:Chip X}
    start: \${3:2026-01-05}
    phases:
      - { name: \${4:Development}, end: \${5:2026-09-30}, margin: \${6:2w} }
      - { name: Manufacture, duration: 4m, margin: -1w/+3w }
      - { name: Packaging, duration: 2m }
    milestones:
      - { name: \${7:Tape-out}, date: \${8:2026-09-30}, symbol: flag }
\${}`;

export const TIMELINE_SPEC: DiagramSpec = {
  lang: 'timeline',
  keys: KEYS,
  sectionOfKey: { rows: 'row', phases: 'phase', milestones: 'milestone', axis: 'axis', range: 'range' },
  values: VALUES,
  dateKeys: DATE_KEYS,
  templateBody: BODY,
  snippetDetail: 'diagram with stages and milestones',
  load: async () => {
    const { parseTimeline, TimelineError } = await import('../shared/timeline/spec.ts');
    return { parse: parseTimeline, isError: (e): e is TimelineErrorType => e instanceof TimelineError };
  },
};

/** The server draws a fenced block as a timeline when the first word of its info string is `timeline`, in any case. */
export const isTimelineInfo = (info: string) => isInfo(info, 'timeline');
export const findTimelineBlocks = (doc: Text, kind: DocKind) => findBlocks(doc, kind, 'timeline');
export const contextAt = (doc: Text, pos: number, kind: DocKind) => contextIn(TIMELINE_SPEC, doc, pos, kind);
export const optionsFor = (hint: Hint, colonFollows = false) => optionsIn(TIMELINE_SPEC, hint, colonFollows);
export const timelineCompletion = (kind: DocKind): CompletionSource => completion(kind, TIMELINE_SPEC);
export const timelineSnippetCompletion = (kind: DocKind): CompletionSource => snippetCompletion(kind, TIMELINE_SPEC);
export const TEMPLATE: Record<DocKind, string> = { markdown: templateFor(TIMELINE_SPEC, 'markdown'), asciidoc: templateFor(TIMELINE_SPEC, 'asciidoc') };
export const templateText = (kind: DocKind) => templateTextFor(TIMELINE_SPEC, kind);
export const insertionFor = (doc: Text, pos: number, kind: DocKind) => insertionIn(TIMELINE_SPEC, doc, pos, kind);
export const insertTimeline = (view: EditorView, kind: DocKind) => insertDiagram(view, kind, TIMELINE_SPEC);
export const diagnoseTimelines = (doc: Text, kind: DocKind) => diagnose(doc, kind, TIMELINE_SPEC);
export const timelineLinter = (kind: DocKind) => diagramLinter(kind, [TIMELINE_SPEC]);

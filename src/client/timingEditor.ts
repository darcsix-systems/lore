// Help for writing a `timing` block in the editor: colours (a wave is coloured entry by entry), completion, a template to insert and a
// live check. The machinery is in diagramEditor.ts, shared with `timeline`; this file says what a timing diagram is.
import { StreamLanguage, type StreamParser } from '@codemirror/language';
import type { CompletionSource } from '@codemirror/autocomplete';
import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { TimelineError as TimingErrorType } from '../shared/timeline/spec.ts';
import { ARROW_KINDS, BUS_ENDS, BUS_FILLS, CLOCKS, GRIDS, KEYS, PALETTES, PALETTE_NAMES, PLACES, VALUES } from '../shared/timing/vocab.ts';
import { completion, contextAt as contextIn, diagnose, findBlocks, insertDiagram, isInfo, snippetCompletion, templateFor, type DiagramSpec, type DocKind } from './diagramEditor.ts';

// ---- colours -----------------------------------------------------------------------------------------------

const WORDS = new Set<string>([
  ...PALETTE_NAMES, ...PALETTES, ...GRIDS, ...BUS_FILLS, ...BUS_ENDS, ...CLOCKS, ...PLACES, 'normal', 'bold', 'true', 'false', 'null',
]);

interface State { /** Inside a quoted wave. */ quoted: boolean; /** In the value of a wave written without quotes. */ bare: boolean; /** The key `wave` was just read: its value is next. */ waveNext: boolean }

/** One entry of a wave: a level, a clock pulse, a hold, a break or a bus label. */
function waveEntry(stream: Parameters<StreamParser<State>['token']>[0]): string | null {
  if (stream.match(/^z?\[(?:[^[\]"]|\[[^\]"]*\])*\]/)) return 'string';        // [label], z[label]
  if (stream.match(/^[01](?![\w[])/)) return 'number';
  if (stream.match(/^[xz](?![\w[])/)) return 'atom';
  if (stream.match(/^[pn](?![\w[])/)) return 'keyword';
  if (stream.match(/^=/)) return 'operator';
  if (stream.match(/^\|/)) return 'operator';
  if (stream.match(/^\.(?!\w)/)) return 'punctuation';
  stream.next();
  return null;
}

/** A small colourer for the YAML of a timing diagram: keys, numbers, colour names, and the entries of each wave. */
export const timingParser: StreamParser<State> = {
  name: 'timing',
  startState: () => ({ quoted: false, bare: false, waveNext: false }),
  copyState: s => ({ ...s }),
  token(stream, state) {
    if (stream.sol()) { state.quoted = false; state.bare = false; state.waveNext = false; }
    if (stream.eatSpace()) return null;
    if (state.quoted) {
      if (stream.match('"')) { state.quoted = false; return 'string'; }
      return waveEntry(stream);
    }
    if (state.bare) {
      if (stream.match(/^[,}]/)) { state.bare = false; return stream.current() === ',' ? 'punctuation' : 'bracket'; }
      return waveEntry(stream);
    }
    if (stream.peek() === '#') { stream.skipToEnd(); return 'comment'; }
    if (stream.match(/^-(?=\s|$)/)) return 'list';
    if (state.waveNext) {
      if (stream.match(':')) return 'punctuation';
      state.waveNext = false;
      if (stream.match('"')) { state.quoted = true; return 'string'; }
      state.bare = true;                                                   // a wave written without quotes runs to a comma or brace
      return waveEntry(stream);
    }
    if (stream.match(/^wave(?=:(?:\s|$))/)) { state.waveNext = true; return 'propertyName'; }
    if (stream.match(/^"(?:[^"\\]|\\.)*"?/) || stream.match(/^'(?:[^']|'')*'?/)) return 'string';
    if (stream.match(/^[{}[\]]/)) return 'bracket';
    if (stream.match(/^,/)) return 'punctuation';
    if (stream.match(/^\.\./)) return 'operator';
    if (stream.match(/^[A-Za-z][\w-]*(?=:(?:\s|$))/)) return 'propertyName';
    if (stream.match(/^:(?=\s|$)/)) return 'punctuation';
    if (stream.match(/^#[0-9a-fA-F]{3,8}\b/)) return 'number';
    if (stream.match(/^[+-]?\d+(?:\.\d+)?(?!\w)/)) return 'number';
    const word = stream.match(/^[A-Za-z][\w-]*/) as RegExpMatchArray | null;
    if (word) return WORDS.has(word[0].toLowerCase()) ? 'atom' : null;
    stream.next();
    return null;
  },
  languageData: { commentTokens: { line: '#' } },
};

export const timingLanguage = StreamLanguage.define(timingParser);

// ---- what a timing diagram is ------------------------------------------------------------------------------

const BODY = `title: \${1:APB write}
numbers: true
grid: ticks
signals:
  - { name: clk, clock: rising }
  - { name: \${2:psel}, type: control, wave: "\${3:0 1 . . 0}" }
  - { name: \${4:paddr}, type: data, wave: "\${5:x [ADDR] . . x}" }
  - { name: \${6:pready}, type: control, wave: "\${7:0 0 0 1 0}" }
arrows:
  - "\${8:psel}@1 -> \${9:pready}@3: \${10:setup}"
\${}`;

export const TIMING_SPEC: DiagramSpec = {
  lang: 'timing',
  // A signal list may hold groups too, so a new item offers `group` along with the settings of a signal.
  keys: { ...KEYS, signal: [...KEYS.signal, KEYS.group[0]] },
  sectionOfKey: { signals: 'signal', arrows: 'arrow', regions: 'region', marks: 'mark', legend: 'legend', style: 'style' },
  values: { ...VALUES, kind: ARROW_KINDS.map(word => ({ word, doc: 'Arrow kind.' })) },
  dateKeys: new Set(),
  templateBody: BODY,
  snippetDetail: 'signals, waves and arrows',
  load: async () => {
    const { parseTiming } = await import('../shared/timing/spec.ts');
    const { TimelineError } = await import('../shared/timeline/spec.ts');
    return { parse: parseTiming, isError: (e): e is TimingErrorType => e instanceof TimelineError };
  },
};

/** The server draws a fenced block as a timing diagram when the first word of its info string is `timing`, in any case. */
export const isTimingInfo = (info: string) => isInfo(info, 'timing');
export const findTimingBlocks = (doc: Text, kind: DocKind) => findBlocks(doc, kind, 'timing');
export const timingContextAt = (doc: Text, pos: number, kind: DocKind) => contextIn(TIMING_SPEC, doc, pos, kind);
export const timingCompletion = (kind: DocKind): CompletionSource => completion(kind, TIMING_SPEC);
export const timingSnippetCompletion = (kind: DocKind): CompletionSource => snippetCompletion(kind, TIMING_SPEC);
export const TIMING_TEMPLATE: Record<DocKind, string> = { markdown: templateFor(TIMING_SPEC, 'markdown'), asciidoc: templateFor(TIMING_SPEC, 'asciidoc') };
export const insertTiming = (view: EditorView, kind: DocKind) => insertDiagram(view, kind, TIMING_SPEC);
export const diagnoseTimings = (doc: Text, kind: DocKind) => diagnose(doc, kind, TIMING_SPEC);

// Syntax colouring for AsciiDoc in the editor. CodeMirror has no official AsciiDoc mode, so this is a small
// line-based parser: it only colours, it never decides what a document means (the server renders it).
import { StreamLanguage, type StreamParser } from '@codemirror/language';
import { timelineParser } from './timelineEditor.ts';
import { timingParser } from './timingEditor.ts';

interface State {
  /** Inside a block whose lines are taken literally until the same delimiter comes back. */
  block: { delimiter: string; kind: 'comment' | 'literal' | 'timeline' | 'timing' | 'register' | 'regmap' | 'memory' } | null;
  /** The line above was [source,timeline] or [source,timing], so the block that starts next holds that diagram. */
  diagram: 'timeline' | 'timing' | 'register' | 'regmap' | 'memory' | null;
  /** The timing colourer's own state: it follows the entries of a wave from one token to the next. */
  timing: { quoted: boolean; bare: boolean; waveNext: boolean };
}

const ADMONITION = /^(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION):(?=\s)/;
const BLOCK_MACRO = /^(?:include|image|video|audio|toc)::\S*\[[^\]]*\]\s*$/;
const INLINE_MACRO = /^(?:link|xref|mailto|image|kbd|btn|menu|footnote|anchor):[^\s[]*\[[^\]\n]*\]/;
const word = /[\p{L}\p{N}]/u;

/** Bold and italic marks only count at the start of a word, as in AsciiDoc. */
const atWordStart = (s: { string: string; pos: number }) => s.pos === 0 || !word.test(s.string[s.pos - 1]!);

export const asciidocParser: StreamParser<State> = {
  name: 'asciidoc',
  startState: () => ({ block: null, diagram: null, timing: { quoted: false, bare: false, waveNext: false } }),
  copyState: s => ({ block: s.block && { ...s.block }, diagram: s.diagram, timing: { ...s.timing } }),
  token(stream, state) {
    // Inside a timeline or timing block the lines are YAML, coloured by that diagram's own parser.
    if (state.block?.kind === 'timeline' || state.block?.kind === 'timing' || state.block?.kind === 'register' || state.block?.kind === 'regmap' || state.block?.kind === 'memory') {
      if (stream.sol() && stream.string.trim() === state.block.delimiter) { stream.skipToEnd(); state.block = null; return 'contentSeparator'; }
      return state.block.kind === 'timeline' ? timelineParser.token(stream, null) : timingParser.token(stream, state.timing);   // a register is coloured like a timing diagram
    }
    if (stream.sol()) {
      const wasDiagram = state.diagram;
      // Attribute lines and block titles keep a pending [source,timeline] for the block that follows.
      if (!state.block && !/^\[.*\]\s*$/.test(stream.string) && !/^\.\S/.test(stream.string)) state.diagram = null;
      if (state.block) {
        // Only a line that is exactly the opening delimiter closes the block ('-----' does not close '----').
        if (stream.string.trim() === state.block.delimiter) { stream.skipToEnd(); const kind = state.block.kind; state.block = null; return kind === 'comment' ? 'comment' : 'contentSeparator'; }
        stream.skipToEnd();
        return state.block.kind === 'comment' ? 'comment' : 'monospace';
      }
      let m: RegExpMatchArray | null;
      if ((m = stream.match(/^\/{4,}\s*$/) as RegExpMatchArray | null)) { state.block = { delimiter: m[0].trim(), kind: 'comment' }; return 'comment'; }
      if (stream.match(/^\/\/.*$/)) return 'comment';
      if ((m = stream.match(/^(?:-{4,}|\.{4,}|\+{4,})\s*$/) as RegExpMatchArray | null)) {
        const delimiter = m[0].trim();
        state.block = { delimiter, kind: wasDiagram && delimiter.startsWith('-') ? wasDiagram : 'literal' };
        if (wasDiagram === 'timing' || wasDiagram === 'register' || wasDiagram === 'regmap' || wasDiagram === 'memory') state.timing = { quoted: false, bare: false, waveNext: false };
        return 'contentSeparator';
      }
      if ((m = stream.match(/^(={1,6})[ \t]+\S.*$/) as RegExpMatchArray | null)) return `heading${m[1]!.length}`;
      if (stream.match(/^(?:={4,}|\*{4,}|_{4,}|--|\|={3,}|,={3,})\s*$/)) return 'contentSeparator';
      if (stream.match(/^:[\w-]+!?:.*$/)) return 'meta';
      if (stream.match(/^\[\[[^\]\n]+\]\]\s*$/)) return 'processingInstruction';
      if ((m = stream.match(/^\[[^\]\n]*\]\s*$/) as RegExpMatchArray | null)) {
        if (/^\[source\s*,\s*timeline\b/i.test(m[0])) state.diagram = 'timeline';
        else if (/^\[source\s*,\s*timing\b/i.test(m[0])) state.diagram = 'timing';
        else if (/^\[source\s*,\s*register\b/i.test(m[0])) state.diagram = 'register';
        else if (/^\[source\s*,\s*regmap\b/i.test(m[0])) state.diagram = 'regmap';
        else if (/^\[source\s*,\s*memory\b/i.test(m[0])) state.diagram = 'memory';
        return 'processingInstruction';
      }
      if (stream.match(/^\.[^\s.].*$/)) return 'strong';                         // block title
      if (stream.match(BLOCK_MACRO)) return 'link';
      if (stream.match(ADMONITION)) return 'keyword';
      if (stream.match(/^(?:\*{1,5}|-|\.{1,5}|\d+\.)[ \t]+/)) return 'list';
    }
    if (stream.match(/^`[^`\n]+`/)) return 'monospace';
    if (stream.match(/^\+\+\+[^+\n]*\+\+\+/)) return 'meta';
    if (atWordStart(stream) && stream.match(/^\*\*?[^*\s](?:[^*\n]*[^*\s])?\*\*?/)) return 'strong';
    if (atWordStart(stream) && stream.match(/^__?[^_\s](?:[^_\n]*[^_\s])?__?/)) return 'emphasis';
    if (stream.match(INLINE_MACRO)) return 'link';
    if (stream.match(/^(?:https?|ftp):\/\/[^\s[<>]+(?:\[[^\]\n]*\])?/)) return 'url';
    if (stream.match(/^<<[^>\n]+>>/)) return 'link';
    if (stream.match(/^\{[\w-]+\}/)) return 'variableName';
    // Nothing special here: move on to the next character that could start something.
    stream.next();
    stream.eatWhile(/[^*_`+<{:hfxlimabk[\s]/);
    return null;
  },
  languageData: { commentTokens: { line: '//', block: { open: '////', close: '////' } } },
};

export const asciidoc = StreamLanguage.define(asciidocParser);

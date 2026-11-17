// Help for writing a `timeline` block in the editor: colours, completion of keys and values, a template to insert, and
// a live check that underlines a mistake where it is. Like asciidoc.ts, this only helps: the server decides what a document means.
import { StreamLanguage, type StreamParser } from '@codemirror/language';
import { snippet, type Completion, type CompletionContext, type CompletionResult, type CompletionSource } from '@codemirror/autocomplete';
import { linter, type Diagnostic } from '@codemirror/lint';
import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { DATE_KEYS, FORMATS, GRIDLINES, KEYS, SYMBOLS, VALUES, WEEK_STARTS, type Section } from '../shared/timeline/vocab.ts';

export type DocKind = 'markdown' | 'asciidoc';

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

// ---- finding the blocks ------------------------------------------------------------------------------------

/** A `timeline` block in the document. Lines count from 1; `first` to `last` are the lines of YAML, not the fences. */
export interface Block { open: number; first: number; last: number; closed: boolean }

/** The server draws a fenced block as a timeline when the first word of its info string is `timeline`, in any case. */
export const isTimelineInfo = (info: string) => info.trim().split(/\s/)[0]!.toLowerCase() === 'timeline';

const MD_FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const ADOC_TIMELINE = /^\[source[ \t]*,[ \t]*timeline\b[^\]]*\][ \t]*$/i;
const ADOC_LITERAL = /^(?:-{4,}|\.{4,}|\+{4,}|\/{4,})[ \t]*$/;

/**
 * Finds every timeline block by reading the lines top to bottom. This is for hints only, and keeps it simple: it knows
 * fenced blocks in Markdown and `[source,timeline]` blocks in AsciiDoc, and ignores fences nested in lists or quotes.
 * Text inside some other fenced or literal block is never taken for a timeline.
 */
export function findTimelineBlocks(doc: Text, kind: DocKind): Block[] {
  // Completion and the live check both ask on every keystroke, so each version of the document is read once.
  let byKind = blockCache.get(doc);
  if (!byKind) blockCache.set(doc, byKind = new Map());
  let blocks = byKind.get(kind);
  if (!blocks) byKind.set(kind, blocks = readBlocks(doc, kind));
  return blocks;
}

const blockCache = new WeakMap<Text, Map<DocKind, Block[]>>();

function readBlocks(doc: Text, kind: DocKind): Block[] {
  const blocks: Block[] = [];
  let inside: { timeline: boolean; closes: (line: string) => boolean; open: number } | null = null;
  let pending = false;       // AsciiDoc: the line above was [source,timeline]
  for (let n = 1; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    if (inside) {
      if (inside.closes(text)) {
        if (inside.timeline) blocks.push({ open: inside.open, first: inside.open + 1, last: n - 1, closed: true });
        inside = null;
      }
      continue;
    }
    if (kind === 'markdown') {
      const m = MD_FENCE.exec(text);
      if (!m) continue;
      const fence = m[1]!, info = m[2]!.trim();
      if (fence[0] === '`' && info.includes('`')) continue;            // `inline` code at the start of a line, not a fence
      const closer = new RegExp(`^ {0,3}\\${fence[0]}{${fence.length},}[ \\t]*$`);
      inside = { timeline: isTimelineInfo(info), closes: l => closer.test(l), open: n };
    } else {
      if (ADOC_TIMELINE.test(text)) { pending = true; continue; }
      if (text.trim() === '') continue;                                    // Asciidoctor lets a blank line sit between an attribute line and its block
      if (/^\[.*\][ \t]*$/.test(text) || /^\.\S/.test(text)) continue;   // other attribute lines and block titles keep what is pending
      if (ADOC_LITERAL.test(text)) {
        const delimiter = text.trim();
        inside = { timeline: pending && delimiter.startsWith('-'), closes: l => l.trim() === delimiter, open: n };
      }
      pending = false;
    }
  }
  if (inside?.timeline) blocks.push({ open: inside.open, first: inside.open + 1, last: doc.lines, closed: false });
  return blocks;
}

// ---- what the cursor is in ---------------------------------------------------------------------------------

export type Hint =
  | { type: 'key'; section: Section; partial: string; used: string[] }
  | { type: 'value'; key: string; partial: string };

const SECTION_OF_KEY: Record<string, Section> = { rows: 'row', phases: 'phase', milestones: 'milestone', axis: 'axis', range: 'range' };
const KEY_LINE = /^(\s*(?:-\s+)?)([A-Za-z][\w-]*)\s*:/;

/** Which kind of settings the line at `col` belongs to: the nearest key above it that sits further left says. */
function sectionAbove(doc: Text, block: Block, lineNo: number, col: number): Section | null {
  for (let n = lineNo - 1; n >= block.first; n--) {
    const m = KEY_LINE.exec(doc.line(n).text);
    if (m && m[1]!.length < col) return SECTION_OF_KEY[m[2]!] ?? null;
  }
  return col === 0 ? 'top' : null;
}

/** Splits flow-style text at the commas that belong to it, not to a list or string inside it. */
function splitFlow(text: string): string[] {
  const parts: string[] = [];
  let depth = 0, quote: string | null = null, start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts;
}

const KEY_AND_VALUE = /^\s*([A-Za-z][\w-]*)\s*:\s*(.*)$/s;
const SETTLED = /^[^\s,{}[\]]*$/;

/** What the person is writing at `pos`, if it is inside a timeline block. */
export function contextAt(doc: Text, pos: number, kind: DocKind): Hint | null {
  const line = doc.lineAt(pos);
  const block = findTimelineBlocks(doc, kind).find(b => line.number >= b.first && line.number <= b.last);
  if (!block) return null;
  const before = doc.sliceString(line.from, pos);

  // Flow brackets still open before the cursor, and whether we are inside a string or a comment.
  const open: Array<{ ch: '{' | '['; at: number }> = [];
  let quote: string | null = null;
  for (let i = 0; i < before.length; i++) {
    const c = before[i]!;
    if (quote) { if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '#' && (i === 0 || /\s/.test(before[i - 1]!))) return null;
    else if (c === '{' || c === '[') open.push({ ch: c, at: i });
    else if ((c === '}' || c === ']') && open.length) open.pop();
  }
  if (quote) return null;

  const top = open[open.length - 1];
  if (top) {
    const inner = before.slice(top.at + 1);
    // The key that owns the brackets. Braces inside a flow list belong to the list's key, whichever item they are.
    const ownerBefore = (at: number) => /([A-Za-z][\w-]*)\s*:\s*$/.exec(before.slice(0, at))?.[1] ?? null;
    const outer = open[open.length - 2];
    const owner = top.ch === '{' && outer?.ch === '[' ? ownerBefore(outer.at) : ownerBefore(top.at);
    const parts = splitFlow(inner);
    const segment = parts[parts.length - 1]!;
    if (top.ch === '[') {
      const partial = segment.trimStart();
      return owner && SETTLED.test(partial) && owner in VALUES ? { type: 'value', key: owner, partial } : null;
    }
    const kv = KEY_AND_VALUE.exec(segment);
    if (kv) return SETTLED.test(kv[2]!) ? { type: 'value', key: kv[1]!, partial: kv[2]! } : null;
    const partial = segment.trimStart();               // a space after the word ends it: nothing to complete
    if (!SETTLED.test(partial)) return null;
    // The kind of settings: named by the key that owns the braces, or else by where the list item sits.
    const itemCol = /^\s*-\s+/.exec(before)?.[0].length ?? 0;
    const section = owner && owner in SECTION_OF_KEY ? SECTION_OF_KEY[owner]! : owner ? null : sectionAbove(doc, block, line.number, itemCol);
    if (!section) return null;
    const used = parts.slice(0, -1).map(p => KEY_AND_VALUE.exec(p)?.[1]).filter((k): k is string => !!k);
    return { type: 'key', section, partial, used };
  }

  const kv = /^(\s*(?:-\s+)?)([A-Za-z][\w-]*)\s*:\s*(.*)$/s.exec(before);
  if (kv) return SETTLED.test(kv[3]!) ? { type: 'value', key: kv[2]!, partial: kv[3]! } : null;
  const fresh = /^(\s*(?:-\s+)?)([\w-]*)$/.exec(before);
  if (!fresh) return null;
  const section = sectionAbove(doc, block, line.number, fresh[1]!.length);
  return section ? { type: 'key', section, partial: fresh[2]!, used: [] } : null;
}

// ---- completion --------------------------------------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, '0');

/** Dates worth offering, from today's date on this computer. */
function dateOptions(): Completion[] {
  const d = new Date();
  const y = d.getFullYear(), m = d.getMonth() + 1;
  return [
    { label: `${y}-${pad(m)}-${pad(d.getDate())}`, detail: 'today', type: 'constant', boost: 2 },
    { label: `${y}-${pad(m)}`, detail: 'this month', type: 'constant', boost: 1 },
    { label: `${y}-Q${Math.floor((m - 1) / 3) + 1}`, detail: 'this quarter', type: 'constant' },
    { label: String(y), detail: 'this year', type: 'constant' },
  ];
}

export function optionsFor(hint: Hint, colonFollows = false): Completion[] {
  if (hint.type === 'key') {
    return KEYS[hint.section].filter(k => !hint.used.includes(k.word))
      .map(k => ({ label: k.word, apply: colonFollows ? k.word : `${k.word}: `, info: k.doc, type: 'property' }));
  }
  const words: Completion[] = (VALUES[hint.key] ?? []).map(v => ({ label: v.word, detail: v.doc, type: 'enum' }));
  return DATE_KEYS.has(hint.key) ? [...words, ...dateOptions()] : words;
}

/** Completion inside a timeline block: the keys that fit where you are, and the values that fit the key. */
export const timelineCompletion = (kind: DocKind): CompletionSource => (context: CompletionContext): CompletionResult | null => {
  const hint = contextAt(context.state.doc, context.pos, kind);
  if (!hint) return null;
  // Choosing a key while the cursor is inside an existing one replaces all of that word, and adds no second colon.
  const line = context.state.doc.lineAt(context.pos);
  const after = line.text.slice(context.pos - line.from);
  const rest = /^[^\s,{}[\]:]*/.exec(after)![0].length;
  const options = optionsFor(hint, hint.type === 'key' && /^[^\s,{}[\]:]*\s*:/.test(after));
  if (!options.length) return null;
  // Nothing typed yet: offer on a key or after a colon only when asked for, so typing prose or names stays quiet.
  if (hint.partial === '' && !context.explicit && hint.type === 'value' && !(hint.key in VALUES) && !DATE_KEYS.has(hint.key)) return null;
  return { from: context.pos - hint.partial.length, to: context.pos + rest, options, validFor: /^[^\s,{}[\]:]*$/ };
};

// ---- inserting a whole timeline ----------------------------------------------------------------------------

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

/** The template as it is inserted, with `${n:text}` fields to tab through. */
export const TEMPLATE: Record<DocKind, string> = {
  markdown: '```timeline\n' + BODY + '\n```',
  asciidoc: '[source,timeline]\n----\n' + BODY + '\n----',
};

/** A template with each `${n:text}` field replaced by its text. */
export const fillFields = (template: string) => template.replace(/\$\{\d*:?([^}]*)\}/g, '$1');

/** The template as it would read once its fields are filled in, to check that what is inserted is a valid timeline. */
export const templateText = (kind: DocKind) => fillFields(TEMPLATE[kind]);

/**
 * Where and what to insert so that the new block stands apart: a blank line above it and below it. On an empty line it
 * goes there; on a line with text it goes below that line. (Without the blank line above, AsciiDoc would read the
 * `[source,timeline]` line as part of the paragraph before it.)
 */
export function insertionFor(doc: Text, pos: number, kind: DocKind): { from: number; to: number; template: string } {
  const line = doc.lineAt(pos);
  const empty = line.text.trim() === '';
  const aboveIsText = line.number > 1 && doc.line(line.number - 1).text.trim() !== '';
  const prefix = empty ? (aboveIsText ? '\n' : '') : '\n\n';
  return { from: empty ? line.from : line.to, to: line.to, template: prefix + TEMPLATE[kind] + '\n' };
}

/** Inserts the template, with its fields ready to fill in. */
export function insertTimeline(view: EditorView, kind: DocKind) {
  const at = insertionFor(view.state.doc, view.state.selection.main.head, kind);
  snippet(at.template)({ state: view.state, dispatch: view.dispatch }, null, at.from, at.to);
  view.focus();
}

/**
 * Typing "timel" at the start of a line offers the whole block (or "t", when asked with Ctrl+Space). It does not wake up
 * for "time", nor on a line that continues a paragraph (the line above has text), so ordinary prose, including a
 * hard-wrapped line that happens to start with "timeline", is left alone and Enter stays Enter.
 */
export const timelineSnippetCompletion = (kind: DocKind): CompletionSource => context => {
  const word = context.matchBefore(context.explicit ? /^[ \t]*t\w*/m : /^[ \t]*timel\w*/m);
  if (!word || contextAt(context.state.doc, context.pos, kind)) return null;
  const n = context.state.doc.lineAt(context.pos).number;
  if (!context.explicit && n > 1 && context.state.doc.line(n - 1).text.trim() !== '') return null;
  const typed = word.text.trimStart();
  const from = word.to - typed.length;
  return {
    from,
    options: [{
      label: 'timeline', detail: 'diagram with stages and milestones', type: 'snippet',
      apply: (view, completion, f, t) => snippet(TEMPLATE[kind])({ state: view.state, dispatch: view.dispatch }, completion, f, t),
    }],
    validFor: /^\w*$/,
  };
};

// ---- the live check ----------------------------------------------------------------------------------------

/**
 * What is wrong in each timeline block, using the same parser as the server. The parser, and the YAML library with it,
 * are loaded the first time a document has a timeline.
 */
export async function diagnoseTimelines(doc: Text, kind: DocKind): Promise<Diagnostic[]> {
  const blocks = findTimelineBlocks(doc, kind);
  if (!blocks.length) return [];
  const { parseTimeline, TimelineError } = await import('../shared/timeline/spec.ts');
  const found: Diagnostic[] = [];
  for (const b of blocks) {
    if (b.last < b.first) continue;                                   // an empty block has nothing to check yet
    const from = doc.line(b.first).from, to = doc.line(b.last).to;
    try { parseTimeline(doc.sliceString(from, to)); }
    catch (e) {
      if (!(e instanceof TimelineError)) continue;
      // Mark the text the mistake is about, or its line when the parser only knows the line, or the block's first line.
      let start: number, end: number;
      if (e.range) { start = from + e.range[0]; end = from + e.range[1]; }
      else { const at = doc.line(Math.min(b.last, b.first + (e.line ?? 1) - 1)); start = at.from; end = at.to; }
      const line = doc.lineAt(start);
      end = Math.max(Math.min(end, line.to), Math.min(start + 1, line.to));   // one line at most, never empty
      found.push({ from: start, to: end, severity: 'error', message: e.message, source: 'timeline' });
    }
  }
  return found;
}

/** Underlines a mistake in a timeline where it is, a moment after typing stops. */
export const timelineLinter = (kind: DocKind) => linter(view => diagnoseTimelines(view.state.doc, kind), { delay: 500 });

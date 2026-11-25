// Help for writing a diagram block (`timeline`, `timing`) in the editor: completion of keys and values, a template to insert,
// and a live check that underlines a mistake where it is. Each kind of diagram is described by a DiagramSpec; the code here
// is the same for all. Like asciidoc.ts, this only helps: the server decides what a document means.
import { snippet, type Completion, type CompletionContext, type CompletionResult, type CompletionSource } from '@codemirror/autocomplete';
import { linter, type Diagnostic } from '@codemirror/lint';
import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

export type DocKind = 'markdown' | 'asciidoc';

interface Word { word: string; doc: string }

/** What the editor needs to know about one kind of diagram. */
export interface DiagramSpec {
  /** The word that names the block: the first word of a Markdown info string, or the second of `[source,<lang>]`. */
  lang: string;
  /** The words of each kind of settings, and which kind a key's list or map holds. */
  keys: Readonly<Record<string, readonly Word[]>>;
  sectionOfKey: Readonly<Record<string, string>>;
  /** Values worth suggesting, by key, and the keys whose value is a date. */
  values: Readonly<Record<string, readonly Word[]>>;
  dateKeys: ReadonlySet<string>;
  /** The YAML of a complete example, with `${n:text}` fields. */
  templateBody: string;
  /** What the offered block is, in a few words. */
  snippetDetail: string;
  /** The parser, loaded the first time a document has one of these blocks. It throws a TimelineError for a mistake. */
  load: () => Promise<{ parse: (source: string) => unknown; isError: (e: unknown) => e is { message: string; range?: [number, number]; line?: number } }>;
}

// ---- finding the blocks ------------------------------------------------------------------------------------

/** A diagram block in the document. Lines count from 1; `first` to `last` are the lines of YAML, not the fences. */
export interface Block { open: number; first: number; last: number; closed: boolean }

/** The diagram block the cursor is in (its fences count as inside), with its text, or null. */
export function diagramAt(doc: Text, pos: number, kind: DocKind, langs: readonly string[]): { lang: string; source: string } | null {
  const line = doc.lineAt(pos).number;
  for (const lang of langs) {
    for (const b of findBlocks(doc, kind, lang)) {
      if (line >= b.open && line <= (b.closed ? b.last + 1 : b.last) && b.last >= b.first) {
        return { lang, source: doc.sliceString(doc.line(b.first).from, doc.line(b.last).to) };
      }
    }
  }
  return null;
}

/** The server draws a fenced block as this kind of diagram when the first word of its info string is its name, in any case. */
export const isInfo = (info: string, lang: string) => info.trim().split(/\s/)[0]!.toLowerCase() === lang;

const MD_FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const adocSource = (lang: string) => new RegExp(`^\\[source[ \\t]*,[ \\t]*${lang}\\b[^\\]]*\\][ \\t]*$`, 'i');
const ADOC_LITERAL = /^(?:-{4,}|\.{4,}|\+{4,}|\/{4,})[ \t]*$/;

/**
 * Finds every block of one kind by reading the lines top to bottom. This is for hints only, and keeps it simple: it knows
 * fenced blocks in Markdown and `[source,<lang>]` blocks in AsciiDoc, and ignores fences nested in lists or quotes.
 * Text inside some other fenced or literal block is never taken for a diagram.
 */
export function findBlocks(doc: Text, kind: DocKind, lang: string): Block[] {
  // Completion and the live check both ask on every keystroke, so each version of the document is read once.
  let byKind = blockCache.get(doc);
  if (!byKind) blockCache.set(doc, byKind = new Map());
  const key = `${kind}:${lang}`;
  let blocks = byKind.get(key);
  if (!blocks) byKind.set(key, blocks = readBlocks(doc, kind, lang));
  return blocks;
}

const blockCache = new WeakMap<Text, Map<string, Block[]>>();

function readBlocks(doc: Text, kind: DocKind, lang: string): Block[] {
  const adocStart = adocSource(lang);
  const blocks: Block[] = [];
  let inside: { wanted: boolean; closes: (line: string) => boolean; open: number } | null = null;
  let pending = false;       // AsciiDoc: the line above was [source,<lang>]
  for (let n = 1; n <= doc.lines; n++) {
    const text = doc.line(n).text;
    if (inside) {
      if (inside.closes(text)) {
        if (inside.wanted) blocks.push({ open: inside.open, first: inside.open + 1, last: n - 1, closed: true });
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
      inside = { wanted: isInfo(info, lang), closes: l => closer.test(l), open: n };
    } else {
      if (adocStart.test(text)) { pending = true; continue; }
      if (text.trim() === '') continue;                                    // Asciidoctor lets a blank line sit between an attribute line and its block
      if (/^\[.*\][ \t]*$/.test(text) || /^\.\S/.test(text)) continue;   // other attribute lines and block titles keep what is pending
      if (ADOC_LITERAL.test(text)) {
        const delimiter = text.trim();
        inside = { wanted: pending && delimiter.startsWith('-'), closes: l => l.trim() === delimiter, open: n };
      }
      pending = false;
    }
  }
  if (inside?.wanted) blocks.push({ open: inside.open, first: inside.open + 1, last: doc.lines, closed: false });
  return blocks;
}

// ---- what the cursor is in ---------------------------------------------------------------------------------

export type Hint =
  | { type: 'key'; section: string; partial: string; used: string[] }
  | { type: 'value'; key: string; partial: string };

const KEY_LINE = /^(\s*(?:-\s+)?)([A-Za-z][\w-]*)\s*:/;

/** Which kind of settings the line at `col` belongs to: the nearest key above it that sits further left says. */
function sectionAbove(spec: DiagramSpec, doc: Text, block: Block, lineNo: number, col: number): string | null {
  for (let n = lineNo - 1; n >= block.first; n--) {
    const m = KEY_LINE.exec(doc.line(n).text);
    if (m && m[1]!.length < col) return spec.sectionOfKey[m[2]!] ?? null;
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

/** What the person is writing at `pos`, if it is inside a block of this kind. */
export function contextAt(spec: DiagramSpec, doc: Text, pos: number, kind: DocKind): Hint | null {
  const line = doc.lineAt(pos);
  const block = findBlocks(doc, kind, spec.lang).find(b => line.number >= b.first && line.number <= b.last);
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
      return owner && SETTLED.test(partial) && owner in spec.values ? { type: 'value', key: owner, partial } : null;
    }
    const kv = KEY_AND_VALUE.exec(segment);
    if (kv) return SETTLED.test(kv[2]!) ? { type: 'value', key: kv[1]!, partial: kv[2]! } : null;
    const partial = segment.trimStart();               // a space after the word ends it: nothing to complete
    if (!SETTLED.test(partial)) return null;
    // The kind of settings: named by the key that owns the braces, or else by where the list item sits.
    const itemCol = /^\s*-\s+/.exec(before)?.[0].length ?? 0;
    const section = owner && owner in spec.sectionOfKey ? spec.sectionOfKey[owner]! : owner ? null : sectionAbove(spec, doc, block, line.number, itemCol);
    if (!section) return null;
    const used = parts.slice(0, -1).map(p => KEY_AND_VALUE.exec(p)?.[1]).filter((k): k is string => !!k);
    return { type: 'key', section, partial, used };
  }

  const kv = /^(\s*(?:-\s+)?)([A-Za-z][\w-]*)\s*:\s*(.*)$/s.exec(before);
  if (kv) return SETTLED.test(kv[3]!) ? { type: 'value', key: kv[2]!, partial: kv[3]! } : null;
  const fresh = /^(\s*(?:-\s+)?)([\w-]*)$/.exec(before);
  if (!fresh) return null;
  const section = sectionAbove(spec, doc, block, line.number, fresh[1]!.length);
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

export function optionsFor(spec: DiagramSpec, hint: Hint, colonFollows = false): Completion[] {
  if (hint.type === 'key') {
    return (spec.keys[hint.section] ?? []).filter(k => !hint.used.includes(k.word))
      .map(k => ({ label: k.word, apply: colonFollows ? k.word : `${k.word}: `, info: k.doc, type: 'property' }));
  }
  const words: Completion[] = (spec.values[hint.key] ?? []).map(v => ({ label: v.word, detail: v.doc, type: 'enum' }));
  return spec.dateKeys.has(hint.key) ? [...words, ...dateOptions()] : words;
}

/** Completion inside a block: the keys that fit where you are, and the values that fit the key. */
export const completion = (kind: DocKind, spec: DiagramSpec): CompletionSource => (context: CompletionContext): CompletionResult | null => {
  const hint = contextAt(spec, context.state.doc, context.pos, kind);
  if (!hint) return null;
  // Choosing a key while the cursor is inside an existing one replaces all of that word, and adds no second colon.
  const line = context.state.doc.lineAt(context.pos);
  const after = line.text.slice(context.pos - line.from);
  const rest = /^[^\s,{}[\]:]*/.exec(after)![0].length;
  const options = optionsFor(spec, hint, hint.type === 'key' && /^[^\s,{}[\]:]*\s*:/.test(after));
  if (!options.length) return null;
  // Nothing typed yet: offer on a key or after a colon only when asked for, so typing prose or names stays quiet.
  if (hint.partial === '' && !context.explicit && hint.type === 'value' && !(hint.key in spec.values) && !spec.dateKeys.has(hint.key)) return null;
  return { from: context.pos - hint.partial.length, to: context.pos + rest, options, validFor: /^[^\s,{}[\]:]*$/ };
};

// ---- inserting a whole diagram -----------------------------------------------------------------------------

/** The template as it is inserted, with `${n:text}` fields to tab through. */
export const templateFor = (spec: DiagramSpec, kind: DocKind) =>
  kind === 'markdown' ? '```' + spec.lang + '\n' + spec.templateBody + '\n```' : `[source,${spec.lang}]\n----\n${spec.templateBody}\n----`;

/** A template with each `${n:text}` field replaced by its text. */
export const fillFields = (template: string) => template.replace(/\$\{\d*:?([^}]*)\}/g, '$1');

/** The template as it would read once its fields are filled in, to check that what is inserted is a valid diagram. */
export const templateText = (spec: DiagramSpec, kind: DocKind) => fillFields(templateFor(spec, kind));

/**
 * Where and what to insert so that the new block stands apart: a blank line above it and below it. On an empty line it
 * goes there; on a line with text it goes below that line. (Without the blank line above, AsciiDoc would read the
 * `[source,<lang>]` line as part of the paragraph before it.)
 */
export function insertionFor(spec: DiagramSpec, doc: Text, pos: number, kind: DocKind): { from: number; to: number; template: string } {
  const line = doc.lineAt(pos);
  const empty = line.text.trim() === '';
  const aboveIsText = line.number > 1 && doc.line(line.number - 1).text.trim() !== '';
  const prefix = empty ? (aboveIsText ? '\n' : '') : '\n\n';
  return { from: empty ? line.from : line.to, to: line.to, template: prefix + templateFor(spec, kind) + '\n' };
}

/** Inserts the template, with its fields ready to fill in. */
export function insertDiagram(view: EditorView, kind: DocKind, spec: DiagramSpec) {
  const at = insertionFor(spec, view.state.doc, view.state.selection.main.head, kind);
  snippet(at.template)({ state: view.state, dispatch: view.dispatch }, null, at.from, at.to);
  view.focus();
}

/**
 * Typing the first five letters of the name at the start of a line ("timel", "timin", "regis") offers the whole block (or "t", when
 * asked with Ctrl+Space). It does not wake up for a shorter word, nor on a line that continues a paragraph (the line above
 * has text), so ordinary prose, including a hard-wrapped line that starts with the name, is left alone and Enter stays Enter.
 */
export const snippetCompletion = (kind: DocKind, spec: DiagramSpec): CompletionSource => context => {
  const word = context.matchBefore(new RegExp(`^[ \\t]*${context.explicit ? spec.lang[0] : spec.lang.slice(0, 5)}\\w*`, 'm'));
  if (!word || contextAt(spec, context.state.doc, context.pos, kind)) return null;
  const n = context.state.doc.lineAt(context.pos).number;
  if (!context.explicit && n > 1 && context.state.doc.line(n - 1).text.trim() !== '') return null;
  const typed = word.text.trimStart();
  const from = word.to - typed.length;
  if (context.explicit && !spec.lang.startsWith(typed.toLowerCase())) return null;
  return {
    from,
    options: [{
      label: spec.lang, detail: spec.snippetDetail, type: 'snippet',
      apply: (view, completion, f, t) => snippet(templateFor(spec, kind))({ state: view.state, dispatch: view.dispatch }, completion, f, t),
    }],
    validFor: /^\w*$/,
  };
};

// ---- the live check ----------------------------------------------------------------------------------------

/**
 * What is wrong in each block of this kind, using the same parser as the server. The parser, and the YAML library with it,
 * are loaded the first time a document has one.
 */
export async function diagnose(doc: Text, kind: DocKind, spec: DiagramSpec): Promise<Diagnostic[]> {
  const blocks = findBlocks(doc, kind, spec.lang);
  if (!blocks.length) return [];
  const { parse, isError } = await spec.load();
  const found: Diagnostic[] = [];
  for (const b of blocks) {
    if (b.last < b.first) continue;                                   // an empty block has nothing to check yet
    const from = doc.line(b.first).from, to = doc.line(b.last).to;
    try { parse(doc.sliceString(from, to)); }
    catch (e) {
      if (!isError(e)) continue;
      // Mark the text the mistake is about, or its line when the parser only knows the line, or the block's first line.
      let start: number, end: number;
      if (e.range) { start = from + e.range[0]; end = from + e.range[1]; }
      else { const at = doc.line(Math.min(b.last, b.first + (e.line ?? 1) - 1)); start = at.from; end = at.to; }
      const line = doc.lineAt(start);
      end = Math.max(Math.min(end, line.to), Math.min(start + 1, line.to));   // one line at most, never empty
      found.push({ from: start, to: end, severity: 'error', message: e.message, source: spec.lang });
    }
  }
  return found;
}

/** Underlines a mistake in any of these diagrams where it is, a moment after typing stops. */
export const diagramLinter = (kind: DocKind, specs: readonly DiagramSpec[]) =>
  linter(async view => (await Promise.all(specs.map(s => diagnose(view.state.doc, kind, s)))).flat(), { delay: 500 });

// Finding and rewriting the links to a document that is being renamed or moved. Pure text work on the source of a document, plus
// the scan of a repo; the writes go through `saveDocument` in write.ts, the only code that writes into a repo.
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import { visit } from 'unist-util-visit';
import type { DocKind } from '../shared/api.ts';
import { MAX_DOC_BYTES, docKind } from './kinds.ts';
import { buildTree, type Repo } from './repos.ts';
import { treeFiles } from '../shared/tree.ts';
import { resolveSafe } from './paths.ts';
import { hashSource, saveDocument } from './write.ts';

export interface RelinkEdit { line: number; before: string; after: string }
export interface RelinkFile { path: string; edits: RelinkEdit[]; hash: string }
export interface RelinkPlan { files: RelinkFile[]; /** Documents that were too large or could not be read. */ skipped: string[] }

const MAX_FILES = 2000;
const SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const PATHLIKE = /(?:\/|\.[A-Za-z0-9]{1,8}$)/;

/** A place in the source where a link target is written, with the target as written. */
interface Target { start: number; end: number; raw: string; wrapped: boolean }

// ---- Markdown ------------------------------------------------------------------------------------------------------

const markdownParser = unified().use(remarkParse).use(remarkFrontmatter, ['yaml']).use(remarkGfm).use(remarkMath);
const HTML_URL = /(\b(?:href|src)\s*=\s*)(?:"([^"]*)"|'([^']*)')/gdi;

function markdownTargets(source: string): Target[] {
  const out: Target[] = [];
  const tree = markdownParser.parse(source);
  visit(tree, node => {
    const at = node.position;
    if (!at || at.start.offset === undefined || at.end.offset === undefined) return;
    const base = at.start.offset, raw = source.slice(base, at.end.offset);
    if (node.type === 'link' || node.type === 'image') {
      // The destination follows the last `](` of the node: the text of a link may hold one too.
      const i = raw.lastIndexOf('](');
      if (i < 0) return;                                           // an autolink or a bare URL
      const m = /^\(\s*(?:<([^>\n]*)>|([^\s)]*))/.exec(raw.slice(i + 1));
      if (!m) return;
      const wrapped = m[1] !== undefined;
      const text = (wrapped ? m[1] : m[2]) ?? '';
      const start = base + i + 1 + m[0].length - text.length - (wrapped ? 1 : 0);
      out.push({ start, end: start + text.length, raw: text, wrapped });
    } else if (node.type === 'definition') {
      const m = /^\[[^\]]*\]:\s*(?:<([^>\n]*)>|(\S+))/.exec(raw);
      if (!m) return;
      const wrapped = m[1] !== undefined;
      const text = (wrapped ? m[1] : m[2]) ?? '';
      const start = base + m[0].length - text.length - (wrapped ? 1 : 0);
      out.push({ start, end: start + text.length, raw: text, wrapped });
    } else if (node.type === 'html') {
      for (const m of raw.matchAll(HTML_URL)) {
        const g = m.indices![2] ?? m.indices![3];
        if (g) out.push({ start: base + g[0], end: base + g[1], raw: m[2] ?? m[3] ?? '', wrapped: false });
      }
    }
  });
  return out;
}

// ---- AsciiDoc ------------------------------------------------------------------------------------------------------

const VERBATIM = /^(-{4,}|\.{4,}|\+{4,}|\/{4,})\s*$/;
const ADOC_MACRO = /(?<![:\w])(include|image)::([^\s[]+)\[/gd;
const ADOC_INLINE = /(?<![:\w])(link|xref|image):(?!:)([^\s[]+)\[/gd;
const ADOC_XREF = /<<([^,>#\s]+)(?:#[^,>]*)?(?:,[^>]*)?>>/gd;

function asciidocTargets(source: string): Target[] {
  const out: Target[] = [];
  let offset = 0, fence: string | null = null;
  for (const line of source.split('\n')) {
    const start = offset;
    offset += line.length + 1;
    const d = VERBATIM.exec(line);
    if (d) { const mark = d[1]!; if (fence === null) fence = mark; else if (fence === mark) fence = null; continue; }
    if (fence !== null) continue;
    for (const re of [ADOC_MACRO, ADOC_INLINE, ADOC_XREF]) {
      for (const m of line.matchAll(re)) {
        const g = m.indices![re === ADOC_XREF ? 1 : 2]!;
        out.push({ start: start + g[0], end: start + g[1], raw: line.slice(g[0], g[1]), wrapped: true });
      }
    }
  }
  return out;
}

// ---- rewriting -----------------------------------------------------------------------------------------------------

const encodeSegments = (p: string) => p.split('/').map(s => encodeURIComponent(s).replace(/\(/g, '%28').replace(/\)/g, '%29')).join('/');

/**
 * What a target should say after `from` has moved to `to`. `oldDoc` and `newDoc` are the document's own path before and after
 * (they differ only for the document that is being moved: its relative links are all counted from somewhere else now).
 * Returns null when the target needs no change, or is not a path in this repository.
 */
export function newTarget(raw: string, wrapped: boolean, oldDoc: string, newDoc: string, from: string, to: string): string | null {
  const m = /^([^?#]*)([?#][\s\S]*)?$/.exec(raw);
  const pathPart = m?.[1] ?? '', rest = m?.[2] ?? '';
  if (!pathPart || SCHEME.test(pathPart) || pathPart.startsWith('//') || /[{}]/.test(pathPart) || !PATHLIKE.test(pathPart)) return null;
  let decoded: string;
  try { decoded = decodeURIComponent(pathPart); } catch { return null; }
  const rooted = decoded.startsWith('/');
  const abs = path.posix.normalize(rooted ? decoded.slice(1) : path.posix.join(path.posix.dirname(oldDoc), decoded));
  if (abs === '..' || abs.startsWith('../') || path.posix.isAbsolute(abs)) return null;
  const resolved = abs === from ? to : abs;
  if (oldDoc === newDoc && resolved === abs) return null;               // an ordinary document, and not a link to the moved one
  let next = rooted ? `/${resolved}` : path.posix.relative(path.posix.dirname(newDoc), resolved);
  if (!rooted && decoded.startsWith('./') && !next.startsWith('../')) next = `./${next}`;
  if (next === decoded) return null;
  const encoded = pathPart.includes('%') || (!wrapped && /[ ()]/.test(next)) ? (rooted ? `/${encodeSegments(next.slice(1))}` : encodeSegments(next)) : next;
  return encoded + rest;
}

const lineOf = (source: string, offset: number) => source.slice(0, offset).split('\n').length;

/** Rewrites the links in one document's source. Pure: nothing is read or written. */
export function relinkSource(kind: DocKind, source: string, oldDoc: string, newDoc: string, from: string, to: string): { text: string; edits: RelinkEdit[] } {
  if (kind === 'html') return { text: source, edits: [] };
  const targets = kind === 'markdown' ? markdownTargets(source) : asciidocTargets(source);
  const edits: Array<RelinkEdit & { start: number; end: number }> = [];
  for (const t of targets) {
    const next = newTarget(t.raw, t.wrapped, oldDoc, newDoc, from, to);
    if (next !== null && next !== t.raw) edits.push({ start: t.start, end: t.end, line: lineOf(source, t.start), before: t.raw, after: next });
  }
  let text = source;
  for (const e of [...edits].sort((a, b) => b.start - a.start)) text = text.slice(0, e.start) + e.after + text.slice(e.end);
  return { text, edits: edits.map(({ line, before, after }) => ({ line, before, after })).sort((a, b) => a.line - b.line) };
}

/** Which documents in the repo would need their links changed if `from` became `to`. Reads only. */
export async function planRelinks(repo: Repo, from: string, to: string): Promise<RelinkPlan> {
  const files: RelinkFile[] = [], skipped: string[] = [];
  const docs = treeFiles(await buildTree(repo)).filter(f => f.kind !== 'html').slice(0, MAX_FILES);
  for (const doc of docs) {
    try {
      const { abs } = await resolveSafe(repo.root, doc.path);
      if ((await stat(abs)).size > MAX_DOC_BYTES) { skipped.push(doc.path); continue; }
      const buf = await readFile(abs);
      let source: string;
      try { source = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { skipped.push(doc.path); continue; }
      const kind = docKind(doc.path);
      if (!kind) continue;
      const { edits } = relinkSource(kind, source, doc.path, doc.path === from ? to : doc.path, from, to);
      if (edits.length) files.push({ path: doc.path, edits, hash: hashSource(source) });
    } catch { skipped.push(doc.path); }
  }
  return { files, skipped };
}

export interface RelinkResult { updated: string[]; skipped: Array<{ path: string; reason: string }> }

/**
 * Rewrites the links in the documents the person agreed to, after `from` has been moved to `to`. Each file must still be what
 * the plan saw (its hash), and is written the way every save is: atomically, and refused if it changed in the meantime.
 * `agreed` names paths as they were before the move.
 */
export async function applyRelinks(rootReal: string, from: string, to: string, agreed: Array<{ path: string; hash: string }>): Promise<RelinkResult> {
  const result: RelinkResult = { updated: [], skipped: [] };
  for (const item of agreed.slice(0, MAX_FILES)) {
    const where = item.path === from ? to : item.path;                  // the moved document is now at its new name
    try {
      const { abs } = await resolveSafe(rootReal, where);
      const source = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(abs));
      if (hashSource(source) !== item.hash) { result.skipped.push({ path: where, reason: 'it changed after the links were listed' }); continue; }
      const kind = docKind(where);
      if (!kind || kind === 'html') continue;
      const { text, edits } = relinkSource(kind, source, item.path, where, from, to);
      if (!edits.length) continue;
      await saveDocument(rootReal, where, text, item.hash);
      result.updated.push(where);
    } catch (e) { result.skipped.push({ path: where, reason: (e as Error).message }); }
  }
  return result;
}

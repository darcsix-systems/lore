import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { MAX_DOC_BYTES, docKind } from './kinds.ts';
import { PathError, resolveSafe } from './paths.ts';
import { newContext, renderDocument } from './render/index.ts';
import type { TimelineEntry } from './render/types.ts';
import { diagramOf, type DiagramKind, type ExportFormat, type Scheme } from './render/diagrams.ts';
import { renderPng } from './pdf/png.ts';

export type { DiagramKind } from './render/diagrams.ts';
type TimelineFormat = ExportFormat;

/** A request the person can fix. `status` is the HTTP status the API uses. */
export class ExportError extends Error {
  readonly status: 400 | 404 | 409 | 413 | 422;
  constructor(message: string, status: 400 | 404 | 409 | 413 | 422 = 422) { super(message); this.name = 'ExportError'; this.status = status; }
}

const NOUN = new Proxy({} as Record<DiagramKind, string>, { get: (_, k) => diagramOf(k as DiagramKind).noun });
const NOUNS = new Proxy({} as Record<DiagramKind, string>, { get: (_, k) => diagramOf(k as DiagramKind).nouns });

/** One timeline (or timing diagram) of a document. `number` counts from 1; `key` identifies its text. */
export interface TimelineInfo { number: number; id: string; title: string; key: string; source: string; error?: string }

/**
 * Finds the timelines in a document by rendering it, so includes, nesting and every other rule are the viewer's own.
 * `number` counts from 1, in document order. Reads only.
 */
export async function listTimelines(root: string, relPath: string, repoId = 'export', diagram: DiagramKind = 'timeline'): Promise<{ rel: string; timelines: TimelineInfo[] }> {
  let located;
  try { located = await resolveSafe(root, relPath); } catch (e) { throw e instanceof PathError ? new ExportError(e.message, e.status === 404 ? 404 : 400) : e; }
  const { abs, rel } = located;
  const kind = docKind(rel);
  if (!kind || kind === 'html') throw new ExportError(`${NOUNS[diagram]} are found in Markdown and AsciiDoc documents.`, 400);
  const info = await stat(abs);
  if (!info.isFile()) throw new ExportError('Not a document.', 404);
  if (info.size > MAX_DOC_BYTES) throw new ExportError('The document is too large.', 413);

  const ctx = newContext(repoId, root, rel);
  const noted: TimelineEntry[] = [];
  diagramOf(diagram).setEntries(ctx, noted);
  await renderDocument(kind, await readFile(abs, 'utf8'), ctx);
  // The render has already read and drawn each one, so what it noted is used as it is.
  const timelines = noted.map((t, i): TimelineInfo => ({ number: i + 1, ...t }));
  return { rel, timelines };
}

const describe = (t: TimelineInfo) => `${t.number}: ${t.id || t.title || '(untitled)'}${t.error ? ' (has a mistake)' : ''}`;

/** `selector` is a number (from 1) or an `id`. With none, the document must hold exactly one timeline. */
export function pickTimeline(timelines: TimelineInfo[], selector?: string, diagram: DiagramKind = 'timeline'): TimelineInfo {
  const noun = NOUN[diagram];
  if (timelines.length === 0) throw new ExportError(`This document has no ${noun}.`, 404);
  const list = `It has: ${timelines.map(describe).join('; ')}.`;
  let found: TimelineInfo | undefined;
  if (selector === undefined || selector === '') {
    if (timelines.length > 1) throw new ExportError(`This document has ${timelines.length} ${noun}s; say which one (a number or an id). ${list}`, 400);
    found = timelines[0];
  } else if (/^\d+$/.test(selector)) {
    found = timelines.find(t => t.number === Number(selector));
    if (!found) throw new ExportError(`There is no ${noun} number ${selector}. ${list}`, 404);
  } else {
    const same = timelines.filter(t => t.id === selector);
    if (same.length > 1) throw new ExportError(`More than one ${noun} has the id "${selector}". Use its number instead. ${list}`, 400);
    found = same[0];
    if (!found) throw new ExportError(`No ${noun} has the id "${selector}". ${list}`, 404);
  }
  if (found!.error) throw new ExportError(`${noun[0]!.toUpperCase()}${noun.slice(1)} ${found!.number} has a mistake: ${found!.error}`, 422);
  return found!;
}

/**
 * The format of a saved timeline, from `--format` and the name given to `-o`. They must agree, and the name must say what
 * the file is: a name like `chart.pdf` would otherwise get HTML in it without a word.
 */
export function chooseTimelineFormat(output: string | undefined, format: string | undefined, diagram: DiagramKind = 'timeline'): TimelineFormat {
  const ext = output ? path.extname(output).toLowerCase() : '';
  if (output && !['.html', '.htm', '.svg', '.png'].includes(ext)) throw new ExportError(`A ${NOUN[diagram]} is saved as .html, .htm, .svg or .png: end the -o name with one of them.`, 400);
  if (format !== undefined && format !== 'html' && format !== 'svg' && format !== 'png') throw new ExportError('--format must be html, svg or png.', 400);
  const chosen: TimelineFormat = (format as TimelineFormat | undefined) ?? (ext === '.svg' ? 'svg' : ext === '.png' ? 'png' : 'html');
  if (output && (ext === '.htm' ? 'html' : ext.slice(1)) !== chosen) throw new ExportError(`--format ${chosen} does not match the name ${path.basename(output)}.`, 400);
  return chosen;
}

/** A page or SVG file is `text`; a PNG is `bytes`. */
export interface TimelineExport { text: string; bytes?: Uint8Array; filename: string; contentType: string }

/** Exports one timeline of a document as a standalone HTML page or SVG image. */
export async function exportTimeline(root: string, relPath: string, selector: string | undefined, format: TimelineFormat, scheme: Scheme = 'auto', repoId = 'export', key?: string, diagram: DiagramKind = 'timeline', scale = 2): Promise<TimelineExport> {
  const { rel, timelines } = await listTimelines(root, relPath, repoId, diagram);
  // The app names a timeline by its place in the page it drew. If the file has changed since, that place may hold another
  // one, or none: say so before anything about the selection, which would be misleading about a document that moved on.
  const stale = () => new ExportError(`The document has changed since this page was drawn, so that ${NOUN[diagram]} may not be the one you chose. Reload the page and try again.`, 409);
  if (key !== undefined && /^\d+$/.test(selector ?? '') && timelines[Number(selector) - 1]?.key !== key) throw stale();
  const t = pickTimeline(timelines, selector, diagram);
  if (key !== undefined && key !== t.key) throw stale();
  const def = diagramOf(diagram);
  if (!def.standalone || !def.fileName) throw new ExportError(`A ${def.noun} cannot be saved as a file.`, 400);
  // A PNG is a picture of the page a person would get as HTML. `auto` has no page to follow, so it is the light colours.
  const file = def.standalone(t.source, format === 'png' ? 'html' : format, { scheme: format === 'png' && scheme === 'auto' ? 'light' : scheme });
  let bytes: Uint8Array | undefined;
  if (format === 'png') {
    try { bytes = await renderPng(file.text, def.selector!, scale); }
    catch (e) { throw e instanceof ExportError || (e as { status?: number }).status ? e : new ExportError(`The picture could not be made: ${(e as Error).message}`, 422); }
  }
  const base = path.posix.basename(rel).replace(/\.[^.]+$/, '');
  // Named by its id when that picks it out of the document, otherwise by its number.
  const unique = t.id !== '' && timelines.filter(x => x.id === t.id).length === 1;
  return { text: bytes ? '' : file.text, bytes, contentType: bytes ? 'image/png' : file.contentType, filename: def.fileName(base, unique ? t.id : timelines.length > 1 ? String(t.number) : '', format) };
}

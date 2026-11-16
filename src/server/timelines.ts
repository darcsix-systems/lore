import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { MAX_DOC_BYTES, docKind } from './kinds.ts';
import { PathError, resolveSafe } from './paths.ts';
import { newContext, renderDocument } from './render/index.ts';
import { TimelineError } from './render/timeline/spec.ts';
import { timelineDrawing } from './render/timeline/index.ts';
import { standaloneTimeline, timelineFileName } from './render/timeline/standalone.ts';
import type { Scheme, TimelineFormat } from './render/timeline/standalone.ts';

/** A request the person can fix. `status` is the HTTP status the API uses. */
export class ExportError extends Error {
  readonly status: 400 | 404 | 413 | 422;
  constructor(message: string, status: 400 | 404 | 413 | 422 = 422) { super(message); this.name = 'ExportError'; this.status = status; }
}

export interface TimelineInfo { number: number; id: string; title: string; source: string; error?: string }

/**
 * Finds the timelines in a document by rendering it, so includes, nesting and every other rule are the viewer's own.
 * `number` counts from 1, in document order. Reads only.
 */
export async function listTimelines(root: string, relPath: string, repoId = 'export'): Promise<{ rel: string; timelines: TimelineInfo[] }> {
  let located;
  try { located = await resolveSafe(root, relPath); } catch (e) { throw e instanceof PathError ? new ExportError(e.message, e.status === 404 ? 404 : 400) : e; }
  const { abs, rel } = located;
  const kind = docKind(rel);
  if (!kind || kind === 'html') throw new ExportError('Timelines are found in Markdown and AsciiDoc documents.', 400);
  const info = await stat(abs);
  if (!info.isFile()) throw new ExportError('Not a document.', 404);
  if (info.size > MAX_DOC_BYTES) throw new ExportError('The document is too large.', 413);

  const ctx = newContext(repoId, root, rel);
  ctx.timelines = [];
  await renderDocument(kind, await readFile(abs, 'utf8'), ctx);
  const timelines = ctx.timelines.map(({ source }, i): TimelineInfo => {
    try { const d = timelineDrawing(source); return { number: i + 1, id: d.id, title: d.title, source }; }
    catch (e) {
      if (!(e instanceof TimelineError)) throw e;
      return { number: i + 1, id: '', title: '', source, error: e.message };
    }
  });
  return { rel, timelines };
}

const describe = (t: TimelineInfo) => `${t.number}: ${t.id || t.title || '(untitled)'}${t.error ? ' (has a mistake)' : ''}`;

/** `selector` is a number (from 1) or an `id`. With none, the document must hold exactly one timeline. */
export function pickTimeline(timelines: TimelineInfo[], selector?: string): TimelineInfo {
  if (timelines.length === 0) throw new ExportError('This document has no timeline.', 404);
  const list = `It has: ${timelines.map(describe).join('; ')}.`;
  let found: TimelineInfo | undefined;
  if (selector === undefined || selector === '') {
    if (timelines.length > 1) throw new ExportError(`This document has ${timelines.length} timelines; say which one (a number or an id). ${list}`, 400);
    found = timelines[0];
  } else if (/^\d+$/.test(selector)) {
    found = timelines.find(t => t.number === Number(selector));
    if (!found) throw new ExportError(`There is no timeline number ${selector}. ${list}`, 404);
  } else {
    const same = timelines.filter(t => t.id === selector);
    if (same.length > 1) throw new ExportError(`More than one timeline has the id "${selector}". Use its number instead. ${list}`, 400);
    found = same[0];
    if (!found) throw new ExportError(`No timeline has the id "${selector}". ${list}`, 404);
  }
  if (found!.error) throw new ExportError(`Timeline ${found!.number} has a mistake: ${found!.error}`, 422);
  return found!;
}

export interface TimelineExport { text: string; filename: string; contentType: string }

/** Exports one timeline of a document as a standalone HTML page or SVG image. */
export async function exportTimeline(root: string, relPath: string, selector: string | undefined, format: TimelineFormat, scheme: Scheme = 'auto', repoId = 'export'): Promise<TimelineExport> {
  const { rel, timelines } = await listTimelines(root, relPath, repoId);
  const t = pickTimeline(timelines, selector);
  const file = standaloneTimeline(t.source, format, { scheme });
  const base = path.posix.basename(rel).replace(/\.[^.]+$/, '');
  // Named by its id when that picks it out of the document, otherwise by its number.
  const unique = t.id !== '' && timelines.filter(x => x.id === t.id).length === 1;
  return { text: file.text, contentType: file.contentType, filename: timelineFileName(base, unique ? t.id : timelines.length > 1 ? String(t.number) : '', format) };
}

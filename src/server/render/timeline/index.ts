import { createHash } from 'node:crypto';
import type { Element } from 'hast';
import { todayDay } from '../../../shared/timeline/dates.ts';
import { layout } from './layout.ts';
import { TimelineError, parseTimeline } from '../../../shared/timeline/spec.ts';
import { drawScene } from './svg.ts';
import type { TimelineEntry } from '../types.ts';

export { TimelineError } from '../../../shared/timeline/spec.ts';

const hash = (source: string) => createHash('sha1').update(source).digest('hex');

/** Identifies the text of a timeline. The app sends it back with an export, so an export of a changed document is refused. */
export const timelineKey = (source: string) => hash(source).slice(0, 12);

export interface Drawing { svg: Element; title: string; id: string; key: string }

/**
 * Turns the YAML in a ```timeline block into an SVG drawing, as a syntax tree. Throws TimelineError for a mistake the
 * author can fix. `nth` is the block's place in its document: it keeps the ids inside the drawing apart when the same
 * block appears twice on a page.
 */
export function timelineDrawing(source: string, now = todayDay(), nth = 0): Drawing {
  const t = parseTimeline(source, now);
  const key = timelineKey(source);
  return { svg: drawScene(layout(t), `tl${key.slice(0, 8)}-${nth}`, t.title || 'Timeline'), title: t.title, id: t.id, key };
}

/** The drawing wrapped for a document, marked with its number and key. */
function renderTimeline(source: string, now: number, nth: number) {
  const d = timelineDrawing(source, now, nth);
  const element: Element = { type: 'element', tagName: 'div', properties: { className: ['timeline'], dataTimeline: String(nth), dataTimelineKey: d.key }, children: [d.svg] };
  return { element, title: d.title, id: d.id, key: d.key };
}

export type Block = { ok: true; element: Element; warnings: string[] } | { ok: false; error: TimelineError };

/**
 * Draws one block of a document and notes it in `entries` (when the caller wants them), whether or not it could be drawn.
 * The drawing's `data-timeline` and its place in `entries` both come from `nth`, and this is the only place that sets
 * either, so they cannot drift apart: export finds a timeline by that number.
 */
export function drawBlock(source: string, nth: number, entries?: TimelineEntry[]): Block {
  try {
    const d = renderTimeline(source, todayDay(), nth);
    if (entries) entries[nth] = { source, id: d.id, title: d.title, key: d.key };
    return { ok: true, element: d.element, warnings: [] };
  } catch (e) {
    if (!(e instanceof TimelineError)) throw e;
    if (entries) entries[nth] = { source, id: '', title: '', key: timelineKey(source), error: e.message };
    return { ok: false, error: e };
  }
}

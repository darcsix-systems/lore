import { createHash } from 'node:crypto';
import type { Element } from 'hast';
import { todayDay } from './dates.ts';
import { layout } from './layout.ts';
import { TimelineError, parseTimeline } from './spec.ts';
import { drawScene } from './svg.ts';

export { TimelineError } from './spec.ts';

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

export const timelineSvg = (source: string, now = todayDay()): Element => timelineDrawing(source, now).svg;

/** The same drawing, wrapped for a document. */
export function renderTimeline(source: string, now = todayDay(), nth = 0): { element: Element; title: string; id: string; key: string } {
  const d = timelineDrawing(source, now, nth);
  const element: Element = { type: 'element', tagName: 'div', properties: { className: ['timeline'], dataTimeline: String(nth), dataTimelineKey: d.key }, children: [d.svg] };
  return { element, title: d.title, id: d.id, key: d.key };
}

export const isTimelineError = (e: unknown): e is TimelineError => e instanceof TimelineError;

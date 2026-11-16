import { createHash } from 'node:crypto';
import type { Element } from 'hast';
import { todayDay } from './dates.ts';
import { layout } from './layout.ts';
import { TimelineError, parseTimeline } from './spec.ts';
import { drawScene } from './svg.ts';

export { TimelineError } from './spec.ts';

/** Turns the YAML in a ```timeline block into an SVG drawing, as a syntax tree. Throws TimelineError for a mistake the author can fix. */
export function timelineDrawing(source: string, now = todayDay()): { svg: Element; title: string; id: string } {
  const t = parseTimeline(source, now);
  const uid = `tl${createHash('sha1').update(source).digest('hex').slice(0, 8)}`;
  return { svg: drawScene(layout(t), uid, t.title || 'Timeline'), title: t.title, id: t.id };
}

export const timelineSvg = (source: string, now = todayDay()): Element => timelineDrawing(source, now).svg;

/** The same drawing, wrapped for a document. */
export function renderTimeline(source: string, now = todayDay()): Element {
  return { type: 'element', tagName: 'div', properties: { className: ['timeline'] }, children: [timelineSvg(source, now)] };
}

export const isTimelineError = (e: unknown): e is TimelineError => e instanceof TimelineError;

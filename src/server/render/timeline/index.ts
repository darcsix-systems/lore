import { createHash } from 'node:crypto';
import type { Element } from 'hast';
import { todayDay } from './dates.ts';
import { layout } from './layout.ts';
import { TimelineError, parseTimeline } from './spec.ts';
import { drawScene } from './svg.ts';

export { TimelineError } from './spec.ts';

/** Turns the YAML in a ```timeline block into an SVG drawing, as a syntax tree. Throws TimelineError for a mistake the author can fix. */
export function timelineSvg(source: string, now = todayDay()): Element {
  const t = parseTimeline(source, now);
  const uid = `tl${createHash('sha1').update(source).digest('hex').slice(0, 8)}`;
  return drawScene(layout(t), uid, t.title || 'Timeline');
}

/** The same drawing, wrapped for a document. */
export function renderTimeline(source: string, now = todayDay()): Element {
  return { type: 'element', tagName: 'div', properties: { className: ['timeline'] }, children: [timelineSvg(source, now)] };
}

export const isTimelineError = (e: unknown): e is TimelineError => e instanceof TimelineError;

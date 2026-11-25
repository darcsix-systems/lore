import type { Element } from 'hast';
import { TimelineError } from '../../../shared/timeline/spec.ts';
import { parseTiming } from '../../../shared/timing/spec.ts';
import type { Style, Timing } from '../../../shared/timing/spec.ts';
import { timelineKey } from '../timeline/index.ts';
import type { TimelineEntry } from '../types.ts';
import { drawTiming } from './draw.ts';

export { TimelineError as TimingError } from '../../../shared/timeline/spec.ts';

export const timingKey = timelineKey;

export interface Drawing { warnings: string[]; svg: Element; title: string; id: string; key: string; palette: Style['palette'] }

/**
 * A PDF has one official style. Colours are the content's own, but the sizes of text and lines are the page's, so a
 * document cannot restyle the print. Everything else (layout, bus shapes) is kept: it decides how the diagram reads.
 */
export function forPrint(t: Timing): Timing {
  return { ...t, style: { ...t.style, lineWidth: 1.6, arrowWidth: 1.2, gridWidth: 1, fontSize: 12, font: null, fontWeight: 500 } };
}

/** Turns the YAML in a ```timing block into an SVG drawing, as a syntax tree. Throws TimingError for a mistake the author can fix. */
export function timingDrawing(source: string, nth = 0, print = false): Drawing {
  const parsed = parseTiming(source);
  const t = print ? forPrint(parsed) : parsed;
  const key = timingKey(source);
  const warnings: string[] = [];
  const svg = drawTiming(t, `tm${key.slice(0, 8)}-${nth}`, t.title || 'Timing diagram', warnings);
  return { warnings: [...new Set(warnings)], svg, title: t.title, id: t.id, key, palette: t.style.palette };
}

export type Block = { ok: true; element: Element; warnings: string[] } | { ok: false; error: TimelineError };

/**
 * Draws one block of a document and notes it in `entries` (when the caller wants them), whether or not it could be drawn.
 * `data-timing` and the place in `entries` both come from `nth`, so a later export can find the diagram by number.
 */
export function drawTimingBlock(source: string, nth: number, entries?: TimelineEntry[], print = false): Block {
  try {
    const d = timingDrawing(source, nth, print);
    if (entries) entries[nth] = { source, id: d.id, title: d.title, key: d.key };
    const element: Element = {
      type: 'element', tagName: 'div',
      properties: { className: ['timing', `tm-${d.palette}`], dataTiming: String(nth), dataTimingKey: d.key },
      children: [d.svg],
    };
    return { ok: true, element, warnings: d.warnings };
  } catch (e) {
    if (!(e instanceof TimelineError)) throw e;
    if (entries) entries[nth] = { source, id: '', title: '', key: timingKey(source), error: e.message };
    return { ok: false, error: e };
  }
}

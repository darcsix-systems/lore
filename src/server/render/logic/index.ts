import type { Element } from 'hast';
import { TimelineError } from '../../../shared/timeline/spec.ts';
import { parseLogic } from '../../../shared/logic/spec.ts';
import type { Logic, Style } from '../../../shared/logic/spec.ts';
import { timelineKey } from '../timeline/index.ts';
import type { TimelineEntry } from '../types.ts';
import { drawLogic } from './draw.ts';

export { TimelineError as LogicError } from '../../../shared/timeline/spec.ts';

export const logicKey = timelineKey;

export interface Drawing { warnings: string[]; svg: Element; title: string; id: string; key: string; palette: Style['palette'] }

/**
 * A PDF has one official style. Colours are the content's own, but the sizes of text and lines are the page's, so a
 * document cannot restyle the print. The layout (gaps, scale) is kept: it decides how the diagram reads.
 */
export function forPrint(g: Logic): Logic {
  return { ...g, style: { ...g.style, lineWidth: 1.4, wireWidth: 1.2, fontSize: 12, font: null, fontWeight: 500 } };
}

/** Turns the YAML in a ```logic block into an SVG drawing, as a syntax tree. Throws LogicError for a mistake the author can fix. */
export function logicDrawing(source: string, print = false): Drawing {
  const parsed = parseLogic(source);
  const g = print ? forPrint(parsed) : parsed;
  return { warnings: [...g.warnings], svg: drawLogic(g, g.title || 'Logic diagram'), title: g.title, id: g.id, key: logicKey(source), palette: g.style.palette };
}

export type Block = { ok: true; element: Element; warnings: string[] } | { ok: false; error: TimelineError };

/**
 * Draws one block of a document and notes it in `entries` (when the caller wants them), whether or not it could be drawn.
 * `data-logic` and the place in `entries` both come from `nth`, so a later export can find the diagram by number.
 */
export function drawLogicBlock(source: string, nth: number, entries?: TimelineEntry[], print = false): Block {
  try {
    const d = logicDrawing(source, print);
    if (entries) entries[nth] = { source, id: d.id, title: d.title, key: d.key };
    const element: Element = {
      type: 'element', tagName: 'div',
      properties: { className: ['logic', `tm-${d.palette}`], dataLogic: String(nth), dataLogicKey: d.key },
      children: [d.svg],
    };
    return { ok: true, element, warnings: d.warnings };
  } catch (e) {
    if (!(e instanceof TimelineError)) throw e;
    if (entries) entries[nth] = { source, id: '', title: '', key: logicKey(source), error: e.message };
    return { ok: false, error: e };
  }
}

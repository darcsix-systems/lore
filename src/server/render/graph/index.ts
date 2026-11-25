import type { Element } from 'hast';
import { TimelineError } from '../../../shared/timeline/spec.ts';
import { parseGraph } from '../../../shared/graph/spec.ts';
import type { Flavour, Graph, Style } from '../../../shared/graph/spec.ts';
import { timelineKey } from '../timeline/index.ts';
import type { TimelineEntry } from '../types.ts';
import { drawGraph } from './draw.ts';

export { TimelineError as GraphError } from '../../../shared/timeline/spec.ts';

export const graphKey = timelineKey;

export interface Drawing { warnings: string[]; svg: Element; title: string; id: string; key: string; palette: Style['palette'] }

/**
 * A PDF has one official style. Colours are the content's own, but the sizes of text and lines are the page's, so a
 * document cannot restyle the print. The layout (gaps, direction) is kept: it decides how the diagram reads.
 */
export function forPrint(g: Graph): Graph {
  return { ...g, style: { ...g.style, lineWidth: 1.4, arrowWidth: 1.2, fontSize: 12, font: null, fontWeight: 500 } };
}

/** Turns the YAML in a ```block or ```state block into an SVG drawing, as a syntax tree. Throws GraphError for a mistake the author can fix. */
export function graphDrawing(flavour: Flavour, source: string, print = false): Drawing {
  const parsed = parseGraph(source, flavour);
  const g = print ? forPrint(parsed) : parsed;
  const svg = drawGraph(g, g.title || (flavour === 'block' ? 'Block diagram' : 'State machine'));
  return { warnings: [...g.warnings], svg, title: g.title, id: g.id, key: graphKey(source), palette: g.style.palette };
}

export type Block = { ok: true; element: Element; warnings: string[] } | { ok: false; error: TimelineError };

/**
 * Draws one block of a document and notes it in `entries` (when the caller wants them), whether or not it could be drawn.
 * `data-block` or `data-state` and the place in `entries` both come from `nth`, so a later export can find the diagram by number.
 */
export function drawGraphBlock(flavour: Flavour) {
  return (source: string, nth: number, entries?: TimelineEntry[], print = false): Block => {
    try {
      const d = graphDrawing(flavour, source, print);
      if (entries) entries[nth] = { source, id: d.id, title: d.title, key: d.key };
      const element: Element = {
        type: 'element', tagName: 'div',
        properties: { className: ['graph', flavour, `tm-${d.palette}`], [flavour === 'block' ? 'dataBlock' : 'dataState']: String(nth), [flavour === 'block' ? 'dataBlockKey' : 'dataStateKey']: d.key },
        children: [d.svg],
      };
      return { ok: true, element, warnings: d.warnings };
    } catch (e) {
      if (!(e instanceof TimelineError)) throw e;
      if (entries) entries[nth] = { source, id: '', title: '', key: graphKey(source), error: e.message };
      return { ok: false, error: e };
    }
  };
}

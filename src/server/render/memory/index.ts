import type { Element } from 'hast';
import { TimelineError } from '../../../shared/timeline/spec.ts';
import { parseMemory } from '../../../shared/memory/spec.ts';
import type { Memory, Style } from '../../../shared/memory/spec.ts';
import { timelineKey } from '../timeline/index.ts';
import type { TimelineEntry } from '../types.ts';
import { drawMemory } from './draw.ts';

export { TimelineError as MemoryError } from '../../../shared/timeline/spec.ts';

export const memoryKey = timelineKey;

export interface Drawing { warnings: string[]; svg: Element; title: string; id: string; key: string; palette: Style['palette'] }

/**
 * A PDF has one official style. Colours are the content's own, but the sizes of text and lines are the page's, so a
 * document cannot restyle the print. Everything else (the width of the column, the height of a region) is kept.
 */
export function forPrint(m: Memory): Memory {
  return { ...m, style: { ...m.style, lineWidth: 1.4, fontSize: 12, font: null, fontWeight: 500 } };
}

/** Turns the YAML in a ```memory block into an SVG drawing, as a syntax tree. Throws MemoryError for a mistake the author can fix. */
export function memoryDrawing(source: string, nth = 0, print = false): Drawing {
  const parsed = parseMemory(source);
  const m = print ? forPrint(parsed) : parsed;
  const key = memoryKey(source);
  const notes: string[] = [];
  const svg = drawMemory(m, `mm${key.slice(0, 8)}-${nth}`, m.title || 'Memory map', notes);
  return { warnings: [...new Set([...m.warnings, ...notes])], svg, title: m.title, id: m.id, key, palette: m.style.palette };
}

export type Block = { ok: true; element: Element; warnings: string[] } | { ok: false; error: TimelineError };

/**
 * Draws one block of a document and notes it in `entries` (when the caller wants them), whether or not it could be drawn.
 * `data-memory` and the place in `entries` both come from `nth`, so a later export can find the diagram by number.
 */
export function drawMemoryBlock(source: string, nth: number, entries?: TimelineEntry[], print = false): Block {
  try {
    const d = memoryDrawing(source, nth, print);
    if (entries) entries[nth] = { source, id: d.id, title: d.title, key: d.key };
    const element: Element = {
      type: 'element', tagName: 'div',
      properties: { className: ['memory', `tm-${d.palette}`], dataMemory: String(nth), dataMemoryKey: d.key },
      children: [d.svg],
    };
    return { ok: true, element, warnings: d.warnings };
  } catch (e) {
    if (!(e instanceof TimelineError)) throw e;
    if (entries) entries[nth] = { source, id: '', title: '', key: memoryKey(source), error: e.message };
    return { ok: false, error: e };
  }
}

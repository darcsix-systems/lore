import type { Element } from 'hast';
import { TimelineError } from '../../../shared/timeline/spec.ts';
import { parseRegister } from '../../../shared/register/spec.ts';
import type { Register, Style } from '../../../shared/register/spec.ts';
import { timelineKey } from '../timeline/index.ts';
import type { TimelineEntry } from '../types.ts';
import { drawRegister } from './draw.ts';

export { TimelineError as RegisterError } from '../../../shared/timeline/spec.ts';

export const registerKey = timelineKey;

export interface Drawing { warnings: string[]; svg: Element; title: string; id: string; key: string; palette: Style['palette'] }

/**
 * A PDF has one official style. Colours are the content's own, but the sizes of text and lines are the page's, so a
 * document cannot restyle the print. Everything else (the size of a bit, the height of a field) is kept: it decides how the diagram reads.
 */
export function forPrint(r: Register): Register {
  return { ...r, style: { ...r.style, lineWidth: 1.4, fontSize: 12, font: null, fontWeight: 500 } };
}

/** Turns the YAML in a ```register block into an SVG drawing, as a syntax tree. Throws RegisterError for a mistake the author can fix. */
export function registerDrawing(source: string, nth = 0, print = false): Drawing {
  const parsed = parseRegister(source);
  const r = print ? forPrint(parsed) : parsed;
  const key = registerKey(source);
  const notes: string[] = [];
  const svg = drawRegister(r, `rg${key.slice(0, 8)}-${nth}`, r.title || 'Register', notes);
  return { warnings: [...new Set([...r.warnings, ...notes])], svg, title: r.title, id: r.id, key, palette: r.style.palette };
}

export type Block = { ok: true; element: Element; warnings: string[] } | { ok: false; error: TimelineError };

/**
 * Draws one block of a document and notes it in `entries` (when the caller wants them), whether or not it could be drawn.
 * `data-register` and the place in `entries` both come from `nth`, so a later export can find the diagram by number.
 */
export function drawRegisterBlock(source: string, nth: number, entries?: TimelineEntry[], print = false): Block {
  try {
    const d = registerDrawing(source, nth, print);
    if (entries) entries[nth] = { source, id: d.id, title: d.title, key: d.key };
    const element: Element = {
      type: 'element', tagName: 'div',
      properties: { className: ['register', `tm-${d.palette}`], dataRegister: String(nth), dataRegisterKey: d.key },
      children: [d.svg],
    };
    return { ok: true, element, warnings: d.warnings };
  } catch (e) {
    if (!(e instanceof TimelineError)) throw e;
    if (entries) entries[nth] = { source, id: '', title: '', key: registerKey(source), error: e.message };
    return { ok: false, error: e };
  }
}

// Keeps the editor and the preview at the same place. Markdown blocks carry `data-source-line`;
// where they don't (AsciiDoc), the two panes follow each other by proportion.

interface Anchor { line: number; top: number }

/** Positions of the marked blocks, measured from the top of the scroll pane's content. */
function anchors(root: ShadowRoot, pane: HTMLElement): Anchor[] {
  const base = pane.getBoundingClientRect().top - pane.scrollTop;
  const out: Anchor[] = [];
  for (const el of root.querySelectorAll<HTMLElement>('[data-source-line]')) {
    const line = Number(el.dataset.sourceLine);
    if (line) out.push({ line, top: el.getBoundingClientRect().top - base });
  }
  return out;
}

const maxScroll = (el: HTMLElement) => Math.max(0, el.scrollHeight - el.clientHeight);

/** The scroll position in the preview that matches `line` (fractional, 1-based) of the source. */
export function previewTopForLine(root: ShadowRoot | null, pane: HTMLElement, line: number, totalLines: number, ratio: number): number {
  const list = root ? anchors(root, pane) : [];
  if (list.length === 0) return ratio * maxScroll(pane);
  const end: Anchor = { line: totalLines + 1, top: pane.scrollHeight };
  let i = -1;
  for (let k = 0; k < list.length; k++) if (list[k]!.line <= line) i = k; else break;
  if (i < 0) return list[0]!.line > 1 ? Math.max(0, (line - 1) / (list[0]!.line - 1)) * list[0]!.top : 0;    // before the first block
  const a = list[i]!, b = list[i + 1] ?? end;
  const f = b.line > a.line ? Math.min(1, (line - a.line) / (b.line - a.line)) : 0;
  return a.top + f * (b.top - a.top);
}

/** The source line (fractional) at the top of the preview pane. */
export function lineForPreviewTop(root: ShadowRoot | null, pane: HTMLElement, totalLines: number, ratio: number): number {
  const list = root ? anchors(root, pane) : [];
  if (list.length === 0) return 1 + ratio * Math.max(0, totalLines - 1);
  const end: Anchor = { line: totalLines + 1, top: pane.scrollHeight };
  const y = pane.scrollTop;
  let i = -1;
  for (let k = 0; k < list.length; k++) if (list[k]!.top <= y) i = k; else break;
  if (i < 0) return 1;
  const a = list[i]!, b = list[i + 1] ?? end;
  const f = b.top > a.top ? Math.min(1, (y - a.top) / (b.top - a.top)) : 0;
  return a.line + f * (b.line - a.line);
}

export const scrollRatio = (el: HTMLElement) => { const m = maxScroll(el); return m ? el.scrollTop / m : 0; };

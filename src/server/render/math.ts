import type { Element, ElementContent, Root, Text } from 'hast';
import { visit, SKIP } from 'unist-util-visit';

const DELIMITED = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]/g;

/**
 * Asciidoctor leaves maths as \( ... \) and \[ ... \] text. Turn those into the
 * nodes rehype-katex understands. Code and preformatted text are left alone.
 */
export function mathFromDelimiters() {
  return (tree: Root) => {
    visit(tree, 'element', (el: Element) => {
      if (el.tagName === 'pre' || el.tagName === 'code') return SKIP;
      const next: ElementContent[] = [];
      let changed = false;
      for (const child of el.children) {
        if (child.type !== 'text') { next.push(child); continue; }
        const text = (child as Text).value;
        let last = 0;
        for (const m of text.matchAll(DELIMITED)) {
          changed = true;
          if (m.index > last) next.push({ type: 'text', value: text.slice(last, m.index) });
          const display = m[2] !== undefined;
          next.push({ type: 'element', tagName: display ? 'div' : 'span',
            properties: { className: ['math', display ? 'math-display' : 'math-inline'] },
            children: [{ type: 'text', value: (m[1] ?? m[2]) as string }] });
          last = m.index + m[0].length;
        }
        if (last === 0) next.push(child);
        else if (last < text.length) next.push({ type: 'text', value: text.slice(last) });
      }
      if (changed) el.children = next;
    });
  };
}

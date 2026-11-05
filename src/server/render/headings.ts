import type { Element, Root } from 'hast';
import { visit } from 'unist-util-visit';
import { toString } from 'hast-util-to-string';
import type { Heading } from '../../shared/api.ts';

export function collectHeadings(into: Heading[]) {
  return (tree: Root) => {
    visit(tree, 'element', (el: Element) => {
      const m = /^h([1-4])$/.exec(el.tagName);
      const id = el.properties.id;
      if (m && typeof id === 'string') into.push({ level: Number(m[1]), id, text: toString(el).trim() });
    });
  };
}

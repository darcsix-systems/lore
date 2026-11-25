import type { Element, Root, RootContent } from 'hast';
import { visit } from 'unist-util-visit';
import { toString } from 'hast-util-to-string';
import { drawBlock } from './timeline/index.ts';
import type { RenderContext } from './types.ts';
import { bundledLanguages, createCssVariablesTheme, createHighlighter } from 'shiki';

// The highlighter colours code with CSS variables, so the active theme decides the palette.
const theme = createCssVariablesTheme({ name: 'lore', variablePrefix: '--shiki-', fontStyle: true });
let highlighter: ReturnType<typeof createHighlighter> | null = null;
const getHighlighter = () => (highlighter ??= createHighlighter({ themes: [theme], langs: [] }));

const langOf = (code: Element): string | null => {
  const cls = Array.isArray(code.properties.className) ? code.properties.className : [];
  const found = cls.find(c => typeof c === 'string' && c.startsWith('language-'));
  return typeof found === 'string' ? found.slice(9).toLowerCase() : null;
};

/** Highlights code blocks, marks Mermaid diagrams for the client to draw, and draws timelines. */
export function highlightCode(ctx?: RenderContext) {
  return async (tree: Root) => {
    const jobs: Array<() => Promise<void>> = [];
    let nth = 0;                       // which timeline this is, counting from 0, so the app can ask for it by number
    visit(tree, 'element', (pre: Element, index, parent) => {
      if (pre.tagName !== 'pre' || !parent || index === undefined) return;
      // A block that replaces the <pre> must carry the marker scroll sync reads, or the preview cannot find its place.
      const line = pre.properties.dataSourceLine;
      const keep = line === undefined ? {} : { dataSourceLine: line };
      const code = pre.children.find((c): c is Element => c.type === 'element' && c.tagName === 'code');
      if (!code) return;
      const lang = langOf(code);
      if (!lang) return;
      if (lang === 'mermaid') {
        parent.children[index] = { type: 'element', tagName: 'pre', properties: { className: ['mermaid'], ...keep },
          children: [{ type: 'text', value: toString(code) }] };
        return;
      }
      if (lang === 'timeline') {
        const source = toString(code);
        const number = nth++;
        const block = drawBlock(source, number, ctx?.timelines);
        if (block.ok) {
          block.element.properties = { ...block.element.properties, ...keep };
          parent.children[index] = block.element;
        } else {
          // The author's mistake: show it above the source, and report it to `lore check`.
          const first = pre.position?.start.line;
          ctx?.problems?.push({ severity: 'error', kind: 'timeline', message: block.error.message,
            line: ctx.lineNumbers && first ? first + (block.error.line ?? 0) : undefined });
          parent.children[index] = { type: 'element', tagName: 'div', properties: { className: ['timeline-failed'], ...keep }, children: [
            { type: 'element', tagName: 'div', properties: { className: ['diagram-error'] }, children: [{ type: 'text', value: `Timeline error: ${block.error.message}` }] },
            pre,
          ] };
        }
        return;
      }
      if (!Object.hasOwn(bundledLanguages, lang)) return;
      jobs.push(async () => {
        const hl = await getHighlighter();
        await hl.loadLanguage(lang as keyof typeof bundledLanguages);
        const out = hl.codeToHast(toString(code).replace(/\n$/, ''), { lang, theme: 'lore' });
        const shikiPre = out.children[0] as Element;
        shikiPre.properties = { className: ['shiki'], dataLang: lang, ...keep };
        parent.children[index] = shikiPre as RootContent as Element;
      });
    });
    await Promise.all(jobs.map(j => j()));
  };
}

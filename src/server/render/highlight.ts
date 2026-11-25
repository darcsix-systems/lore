import type { Element, Root, RootContent } from 'hast';
import { visit } from 'unist-util-visit';
import { toString } from 'hast-util-to-string';
import { drawBlock } from './timeline/index.ts';
import { drawTimingBlock } from './timing/index.ts';
import { drawRegisterBlock } from './register/index.ts';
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

/** Highlights code blocks, marks Mermaid diagrams for the client to draw, and draws timelines, timing diagrams and register diagrams. */
export function highlightCode(ctx?: RenderContext) {
  return async (tree: Root) => {
    const jobs: Array<() => Promise<void>> = [];
    let nthTiming = 0, nthRegister = 0;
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
      if (lang === 'timeline' || lang === 'timing' || lang === 'register') {
        const timing = lang === 'timing', register = lang === 'register';
        const source = toString(code);
        const number = register ? nthRegister++ : timing ? nthTiming++ : nth++;
        const print = ctx?.target === 'pdf';
        const block = register ? drawRegisterBlock(source, number, ctx?.registers, print) : timing ? drawTimingBlock(source, number, ctx?.timings, print) : drawBlock(source, number, ctx?.timelines);
        if (block.ok) {
          const first = pre.position?.start.line;
          for (const message of block.warnings) ctx?.problems?.push({ severity: 'warning', kind: register ? 'register' : 'timing', message, line: ctx.lineNumbers && first ? first : undefined });
          block.element.properties = { ...block.element.properties, ...keep };
          parent.children[index] = block.element;
        } else {
          // The author's mistake: show it above the source, and report it to `lore check`.
          const first = pre.position?.start.line;
          const kind = register ? 'Register diagram' : timing ? 'Timing diagram' : 'Timeline';
          ctx?.problems?.push({ severity: 'error', kind: register ? 'register' : timing ? 'timing' : 'timeline', message: block.error.message,
            line: ctx.lineNumbers && first ? first + (block.error.line ?? 0) : undefined });
          parent.children[index] = { type: 'element', tagName: 'div', properties: { className: [register ? 'register-failed' : timing ? 'timing-failed' : 'timeline-failed'], ...keep }, children: [
            { type: 'element', tagName: 'div', properties: { className: ['diagram-error'] }, children: [{ type: 'text', value: `${kind} error: ${block.error.message}` }] },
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

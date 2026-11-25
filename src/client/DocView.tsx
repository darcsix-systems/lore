import { useEffect, useLayoutEffect, useRef } from 'react';
import katexCss from 'katex/dist/katex.min.css?inline';
import contentCss from './content.css?inline';
import { TIMELINE_CSS } from '../shared/timelineCss.ts';
import { TIMING_APP_VARS, TIMING_CSS } from '../shared/timingCss.ts';
import { REGISTER_CSS } from '../shared/registerCss.ts';
import { MEMORY_CSS } from '../shared/memoryCss.ts';
import { GRAPH_CSS } from '../shared/graphCss.ts';
import { LOGIC_CSS } from '../shared/logicCss.ts';
import { REGMAP_CSS } from '../shared/regmapCss.ts';
import type { RenderedDoc } from '../shared/api.ts';
import { drawDiagrams } from './mermaid.ts';
import { addTimelineTools, type ExportTimeline } from './timelineTools.ts';

interface Props {
  doc: RenderedDoc;
  hash: string;
  onNavigate: (url: string) => void;
  onAnchor: (hash: string) => void;
  onActiveHeading: (id: string | null) => void;
  /** The theme's extra CSS, applied to the document only. */
  customCss: string;
  /** Changes when the theme's colours change, so diagrams can be drawn again. */
  themeKey: string;
  /** A live preview next to an editor: keeps the reader's scroll position instead of jumping to the top or a heading. */
  live?: boolean;
  /** Saves one timeline as a standalone file. Not offered in the live preview, which shows unsaved text. */
  onExportTimeline?: ExportTimeline;
}

const find = (root: ShadowRoot, id: string) => {
  try { return root.getElementById(decodeURIComponent(id)); } catch { return null; }
};

/**
 * Shows server-sanitised HTML in a shadow root, so document styles and app
 * styles cannot affect each other. Links are handled here, not by the browser.
 */
export function DocView({ doc, hash, onNavigate, onAnchor, onActiveHeading, customCss, themeKey, live, onExportTimeline }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const version = useRef(0);
  const exportRef = useRef(onExportTimeline);
  exportRef.current = onExportTimeline;

  useLayoutEffect(() => {
    const el = host.current!;
    const root = el.shadowRoot ?? el.attachShadow({ mode: 'open' });
    const mine = ++version.current;
    root.innerHTML = `<style>${katexCss}\n${TIMELINE_CSS}\n${TIMING_CSS}\n${REGISTER_CSS}\n${MEMORY_CSS}\n${GRAPH_CSS}\n${LOGIC_CSS}\n${REGMAP_CSS}\n${TIMING_APP_VARS}\n${contentCss}</style><style id="user-css"></style><article class="doc" data-mode="${document.documentElement.dataset.mode === 'light' ? 'light' : 'dark'}">${doc.html}</article>`;
    if (!live && exportRef.current) addTimelineTools(root, () => exportRef.current);
    if (!live) { if (hash.length > 1) find(root, hash.slice(1))?.scrollIntoView(); else el.closest('.scroll')?.scrollTo(0, 0); }
    void drawDiagrams(root, () => version.current === mine).then(() => {
      if (!live && version.current === mine && hash.length > 1) find(root, hash.slice(1))?.scrollIntoView();
    });
    // Only re-render when the content changes, not when the URL hash does.
  }, [doc]);

  useEffect(() => {
    const root = host.current!.shadowRoot!;
    if (hash.length > 1) find(root, hash.slice(1))?.scrollIntoView();
  }, [hash]);

  // The theme's own CSS goes in after the document styles, so it can override them.
  useEffect(() => {
    const style = host.current!.shadowRoot!.getElementById('user-css');
    if (style) style.textContent = customCss;
  }, [customCss, doc]);

  // Diagrams bake colours into their SVG, so they are drawn again when the theme changes.
  const firstTheme = useRef(true);
  useEffect(() => {
    if (firstTheme.current) { firstTheme.current = false; return; }
    const root = host.current!.shadowRoot!;
    const mine = version.current;
    root.querySelector<HTMLElement>('article.doc')?.setAttribute('data-mode', document.documentElement.dataset.mode === 'light' ? 'light' : 'dark');
    void drawDiagrams(root, () => version.current === mine, true);
  }, [themeKey]);

  useEffect(() => {
    const root = host.current!.shadowRoot!;
    const click = (e: Event) => {
      const a = (e.composedPath()[0] as Element | undefined)?.closest?.('a');
      if (!a || (e as MouseEvent).defaultPrevented) return;
      const href = a.getAttribute('href') ?? '';
      const plain = (e as MouseEvent).button === 0 && !(e as MouseEvent).metaKey && !(e as MouseEvent).ctrlKey && !(e as MouseEvent).shiftKey;
      if (a.hasAttribute('data-anchor')) {
        e.preventDefault();
        find(root, href.slice(1))?.scrollIntoView();
        onAnchor(href);
      } else if (a.hasAttribute('data-doc') && plain) {
        e.preventDefault();
        onNavigate(href);
      }
    };
    root.addEventListener('click', click);
    return () => root.removeEventListener('click', click);
  }, [onAnchor, onNavigate]);

  // Tracks which heading is at the top of the pane, for the contents list.
  useEffect(() => {
    const scroller = host.current!.closest('.scroll') as HTMLElement | null;
    const root = host.current!.shadowRoot!;
    if (!scroller) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const limit = scroller.getBoundingClientRect().top + 96;
      let active: string | null = null;
      const headings = [...root.querySelectorAll<HTMLElement>('h1[id],h2[id],h3[id],h4[id]')];
      for (const h of headings) {
        if (h.getBoundingClientRect().top <= limit) active = h.id; else break;
      }
      // The last headings of a short page can never reach the top, so at the bottom the last one counts.
      if (headings.length && scroller.scrollTop > 0 && scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) active = headings.at(-1)!.id;
      onActiveHeading(active);
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    scroller.addEventListener('scroll', onScroll, { passive: true });
    update();
    return () => { scroller.removeEventListener('scroll', onScroll); if (frame) cancelAnimationFrame(frame); };
  }, [doc, onActiveHeading]);

  return <div ref={host} className="doc-host" />;
}

import { TIMELINE_CSS, TIMELINE_PRINT_VARS } from '../../shared/timelineCss.ts';
import { TIMING_CSS, TIMING_PRINT_VARS } from '../../shared/timingCss.ts';
import { REGISTER_CSS } from '../../shared/registerCss.ts';
import { MEMORY_CSS } from '../../shared/memoryCss.ts';
import { GRAPH_CSS } from '../../shared/graphCss.ts';
import { LOGIC_CSS } from '../../shared/logicCss.ts';
import { REGMAP_CSS } from '../../shared/regmapCss.ts';
import type { Heading } from '../../shared/api.ts';
import type { PdfTeam } from './team.ts';
import type { Provenance } from './provenance.ts';

export const ORIGIN = 'http://docs.invalid';

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * A CSS string literal. Text comes from untrusted documents and branch names and lands inside a
 * <style> element, so `<` is escaped too: otherwise `</style>` in a title would end the element.
 */
export const cssString = (s: string) =>
  `"${s.replace(/\s+/g, ' ').replace(/[\\"<>&]/g, c => `\\${c.charCodeAt(0).toString(16)} `)}"`;

/** The audit line printed on every page. */
export const footerLine = (p: Provenance) =>
  [p.repo, p.path, p.branch, p.tag, p.commit.slice(0, 12), p.status === 'draft' ? 'DRAFT' : ''].filter(Boolean).join(' · ');

export function pageRules(title: string, prov: Provenance, cover: boolean): string {
  const small = 'font: 400 7pt Inter, sans-serif; color: #5d6878;';
  return `@page { size: A4; margin: 20mm 20mm 19mm;
    @top-left { content: ${cssString(title)}; ${small} }
    @bottom-left { content: ${cssString(footerLine(prov))}; ${small} }
    @bottom-right { content: counter(page) " / " counter(pages); ${small} } }
  ${cover ? '@page :first { @top-left { content: none } @bottom-right { content: none } }' : ''}`;
}

export const DRAFT_MARK_CSS = `body::before { content: "DRAFT"; position: fixed; top: 110mm; left: 0; right: 0; text-align: center; font: 700 96pt Inter, sans-serif; letter-spacing: .08em; color: rgba(190,30,30,.11); transform: rotate(-32deg); pointer-events: none; }`;

export interface PageInput {
  title: string;
  html: string;
  headings: Heading[];
  prov: Provenance;
  team: Pick<PdfTeam, 'organisation' | 'logo'>;
  /** Page of each heading, from the first print. Placeholders on the first pass. */
  pages?: Record<string, number>;
}

/** The first top-level heading is the cover title, so it is not repeated in the body. */
function withoutTitleHeading(html: string, title: string, headings: Heading[]) {
  const first = headings.find(h => h.level === 1);
  return first && first.text === title ? html.replace(/<h1[^>]*>[\s\S]*?<\/h1>/, '') : html;
}

/**
 * The headings listed on the contents page. The "Footnotes" heading that a document with footnotes gets is a label for
 * screen readers, hidden in the PDF (see official.css), so it has no place on the page to point to and is left out.
 */
export function tocHeadings(headings: Heading[]) { return headings.filter(h => (h.level === 2 || h.level === 3) && h.id !== 'footnote-label'); }

/** The whole document as one HTML page in the official style. Scripts here are ours; document content was sanitised earlier. */
export function buildPage({ title, html, headings, prov, team, pages }: PageInput): string {
  const toc = tocHeadings(headings);
  const tocHtml = toc.length ? `<nav class="toc"><h2>Contents</h2><ol>${toc.map(h =>
    `<li class="l${h.level}"><a href="#${esc(h.id)}"><span class="t">${esc(h.text)}</span><span class="p">${pages?.[h.id] ?? '000'}</span></a></li>`).join('')}</ol></nav>` : '';
  const meta: Array<[string, string]> = [['Repository', prov.repo], ['Document', prov.path], ['Branch', prov.branch], ['Tag', prov.tag], ['Commit', prov.commit]];
  if (prov.status === 'draft') meta.push(['Status', 'DRAFT: includes uncommitted changes']);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="stylesheet" href="/katex/katex.min.css"><link rel="stylesheet" href="/style/official.css">
<style>${pageRules(title, prov, true)}</style>
<style>${TIMELINE_CSS}\n${TIMELINE_PRINT_VARS}\n${TIMING_CSS}\n${REGISTER_CSS}\n${MEMORY_CSS}\n${GRAPH_CSS}\n${LOGIC_CSS}\n${REGMAP_CSS}\n${TIMING_PRINT_VARS}</style>
<script src="/mermaid/mermaid.min.js"></script>
<script>/* Mermaid draws every diagram itself when the page finishes loading, unless startOnLoad is already off. This must run
   before that moment, not after the fonts load, or the library renders with its default theme and font and our run() finds nothing to do. */
mermaid.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'strict', fontFamily: 'Inter, sans-serif' });</script></head><body>
${prov.status === 'draft' ? '<div class="draft-mark">DRAFT</div>' : ''}
<section class="cover">${team.logo ? `<img class="logo${team.logo.position === 'right' ? ' right' : ''}" alt="" src="${team.logo.dataUri}">` : ''}${team.organisation ? `<div class="org">${esc(team.organisation)}</div>` : ''}<h1>${esc(title)}</h1>
<dl>${meta.filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></section>
${tocHtml}
<main>${withoutTitleHeading(html, title, headings)}</main>
<script>(async () => {
  await Promise.all(['400 16px Inter', '600 16px Inter', '700 16px Inter', '16px "JetBrains Mono"'].map(f => document.fonts.load(f)));
  await mermaid.run();
  await document.fonts.ready;
  window.__ready = true;
})().catch(e => { window.__failed = String(e); });</script></body></html>`;
}

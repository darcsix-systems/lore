import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { PDFDocument, PDFHexString, PDFName, type PDFDict } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { Browser, Page } from 'puppeteer-core';
import type { DocKind } from '../../shared/api.ts';
import { ASSET_TYPES, HTML_TYPE, MAX_DOC_BYTES, RAW_EXTRA_TYPES, docKind } from '../kinds.ts';
import { PathError, inside, resolveSafe } from '../paths.ts';
import { newContext, renderDocument } from '../render/index.ts';
import { TOOL_ROOT } from '../toolRoot.ts';
import { launchEngine, oneAtATime } from './engine.ts';
import { PdfError } from './errors.ts';
import { DRAFT_MARK_CSS, ORIGIN, buildPage, pageRules, tocHeadings } from './page.ts';
import { changedFiles, readGitFacts, type Provenance } from './provenance.ts';
import type { PdfTeam } from './team.ts';

const PRINT_TIMEOUT_MS = 120_000;
const MAX_WARNINGS = 20;

/** Where the engine finds what the page asks for. The page can reach nothing else. */
const nm = (...p: string[]) => path.join(TOOL_ROOT, 'node_modules', ...p);
const TOOL_ROUTES: Record<string, string> = {
  'fonts/inter': nm('@fontsource/inter/files'),
  'fonts/jetbrains': nm('@fontsource/jetbrains-mono/files'),
  katex: nm('katex/dist'),
  mermaid: nm('mermaid/dist'),
  style: path.join(TOOL_ROOT, 'pdf-style'),
};
const TOOL_TYPES: Record<string, string> = {
  '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.svg': 'image/svg+xml',
};
const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');
/** Strictly under `root`: the folder itself does not count. */
const within = (root: string, p: string) => p !== root && inside(root, p);

export interface ExportRepo { name: string; root: string; hasId: boolean }
export interface ExportOptions { team: Pick<PdfTeam, 'organisation' | 'logo'>; strict?: boolean }
export interface ExportResult { bytes: Buffer; filename: string; prov: Provenance; warnings: string[]; title: string }

interface Serve {
  repo: ExportRepo;
  /** The generated page, for documents we render ourselves. */
  index?: string;
  /** Repo files the page may load. Undefined means any file of a type an HTML document may use. */
  allowed?: Set<string>;
  htmlDoc: boolean;
  used: Set<string>;
  blocked: Set<string>;
}

/** Everything the page asks for is answered here: our own files, the document's own files, nothing else. */
async function serve(page: Page, s: Serve) {
  await page.setRequestInterception(true);
  page.on('request', async req => {
    try {
      const url = new URL(req.url());
      if (url.protocol === 'data:') return await req.continue();
      if (url.origin !== ORIGIN) { s.blocked.add(url.host || url.protocol); return await req.abort('blockedbyclient'); }
      const p = decodeURIComponent(url.pathname).slice(1);
      if (p === 'index.html' && s.index !== undefined) return await req.respond({ status: 200, contentType: 'text/html', body: s.index });
      for (const [prefix, dir] of Object.entries(TOOL_ROUTES)) {
        if (!p.startsWith(`${prefix}/`)) continue;
        const file = path.resolve(dir, p.slice(prefix.length + 1));
        const type = TOOL_TYPES[path.extname(file).toLowerCase()];
        if (!within(dir, file) || !type) break;
        return await req.respond({ status: 200, contentType: type, body: await readFile(file) });
      }
      if (p.startsWith('doc/')) {
        const { abs, rel } = await resolveSafe(s.repo.root, p.slice(4));
        const ext = path.extname(rel).toLowerCase();
        const type = s.htmlDoc ? (docKind(rel) === 'html' ? HTML_TYPE : RAW_EXTRA_TYPES[ext] ?? ASSET_TYPES[ext]) : ASSET_TYPES[ext];
        if (type && ext !== '.pdf' && (!s.allowed || s.allowed.has(rel))) {
          s.used.add(rel);
          return await req.respond({ status: 200, contentType: type, body: await readFile(abs) });
        }
        s.blocked.add(`file ${rel}`);
      } else {
        s.blocked.add(`a file outside the document's folder (${p})`);   // such as ../x from a page at the top of the repo
      }
      return await req.respond({ status: 404, body: '' });
    } catch (e) {
      if (!(e instanceof PathError)) s.blocked.add('an unreadable file');
      try { await req.respond({ status: 404, body: '' }); } catch { /* the page may already be closed */ }
    }
  });
}

/** Reads each heading's page from the PDF's named destinations. */
async function headingPages(bytes: Uint8Array, ids: string[]): Promise<Record<string, number>> {
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  const doc = await task.promise;
  try {
    const pages: Record<string, number> = {};
    for (const id of ids) {
      const dest = await doc.getDestination(id);
      if (!dest) throw new PdfError(`The PDF has no destination for the heading "${id}", so the contents page cannot be numbered.`, 422);
      pages[id] = (await doc.getPageIndex(dest[0] as never)) + 1;
    }
    return pages;
  } finally { await task.destroy(); }
}

async function print(browser: Browser, prepare: (page: Page) => Promise<void>): Promise<Buffer> {
  const page = await browser.newPage();
  try {
    await prepare(page);
    return Buffer.from(await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true, timeout: PRINT_TIMEOUT_MS }));
  } finally { await page.close(); }
}

/** Fonts an HTML document uses that are neither bundled nor loaded from its own files come from the machine. */
async function systemFonts(page: Page): Promise<string[]> {
  const cdp = await page.createCDPSession();
  const found = new Set<string>();
  try {
    await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
    const ids: number[] = [];
    const walk = (n: { nodeId: number; nodeType: number; children?: unknown[] }) => {
      if (ids.length >= 3000) return;
      if (n.nodeType === 1) ids.push(n.nodeId);
      for (const c of (n.children ?? []) as Array<typeof n>) walk(c);
    };
    walk(root as never);
    for (const nodeId of ids) {
      const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId }).catch(() => ({ fonts: [] }));
      for (const f of fonts) if (!f.isCustomFont && f.glyphCount > 0) found.add(f.familyName);
    }
  } finally { await cdp.detach().catch(() => undefined); }
  return [...found].sort();
}

async function stamp(bytes: Buffer, title: string, prov: Provenance): Promise<Buffer> {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  pdf.setTitle(title, { showInWindowTitleBar: true });
  pdf.setSubject(`${prov.repo}/${prov.path}`);
  pdf.setKeywords([prov.repo, prov.branch, prov.tag, prov.commit].filter(Boolean));
  pdf.setCreator('docs-tool');
  const info = pdf.context.lookup(pdf.context.trailerInfo.Info) as PDFDict;
  // Hex strings carry any character; a plain string would garble non-Latin names.
  for (const [k, v] of Object.entries({ DocsRepo: prov.repo, DocsPath: prov.path, DocsCommit: prov.commit, DocsBranch: prov.branch, DocsTag: prov.tag, DocsStatus: prov.status })) {
    info.set(PDFName.of(k), PDFHexString.fromText(v));
  }
  return Buffer.from(await pdf.save({ useObjectStreams: false }));
}

/** Makes a PDF of one document, in the official style, with the audit trail from git. */
export function exportDocument(repo: ExportRepo, relPath: string, opts: ExportOptions): Promise<ExportResult> {
  return oneAtATime(() => run(repo, relPath, opts));
}

async function run(repo: ExportRepo, relPath: string, opts: ExportOptions): Promise<ExportResult> {
  let located;
  try { located = await resolveSafe(repo.root, relPath); } catch (e) { throw e instanceof PathError ? new PdfError(e.message, e.status === 404 ? 404 : 400) : e; }
  const { abs, rel } = located;
  const kind: DocKind | null = docKind(rel);
  if (!kind) throw new PdfError('Only Markdown, AsciiDoc and HTML documents can be exported.', 400);
  const info = await stat(abs);
  if (!info.isFile()) throw new PdfError('Not a document.', 404);
  if (info.size > MAX_DOC_BYTES) throw new PdfError('The document is too large to export.', 413);

  const facts = await readGitFacts(repo.root);      // refuses before any work if the source can't be identified
  const warnings: string[] = [];
  const used = new Set<string>(), blocked = new Set<string>();
  const browser = await launchEngine();
  let bytes: Buffer, title: string, touched: Set<string>, prov: Provenance;
  const makeProv = (changed: string[]): Provenance => ({
    repo: repo.name, path: rel,
    commit: facts.commit, branch: facts.branch, tag: facts.tag, status: changed.length ? 'draft' : 'clean',
  });
  try {
    if (kind === 'html') {
      const source = await readFile(abs, 'utf8');
      title = source.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim() || path.posix.basename(rel);
      const page = await browser.newPage();
      try {
        await page.setJavaScriptEnabled(false);     // the document is shown as authored, but never runs
        await serve(page, { repo, htmlDoc: true, used, blocked });
        await page.goto(`${ORIGIN}/doc/${enc(rel)}`, { waitUntil: 'networkidle0', timeout: PRINT_TIMEOUT_MS });
        // Everything the document loaded is known now, so the draft mark can be right before printing.
        touched = new Set([rel, ...used]);
        const changed = await changedFiles(repo.root, [...touched]);
        prov = makeProv(changed);
        if (changed.length) warnings.push(`Draft: uncommitted changes in ${changed.join(', ')}`);
        const fonts = await systemFonts(page);
        if (fonts.length) warnings.push(`This document uses fonts from the computer (${fonts.join(', ')}). The PDF can look different when made on another machine.`);
        await page.addStyleTag({ content: `@font-face { font-family: Inter; src: url(/fonts/inter/inter-latin-400-normal.woff2) format("woff2"); font-weight: 400; }
          ${pageRules(title, prov, false)}${prov.status === 'draft' ? DRAFT_MARK_CSS : ''}` });
        await page.evaluate(() => document.fonts.load('400 7pt Inter'));
        bytes = Buffer.from(await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true, timeout: PRINT_TIMEOUT_MS }));
      } finally { await page.close(); }
    } else {
      const ctx = newContext(repo.name, repo.root, rel, undefined, 'pdf');
      const rendered = await renderDocument(kind, await readFile(abs, 'utf8'), ctx);
      title = rendered.title;
      touched = new Set([rel, ...ctx.files!]);
      const changed = await changedFiles(repo.root, [...touched]);
      prov = makeProv(changed);
      if (changed.length) warnings.push(`Draft: uncommitted changes in ${changed.join(', ')}`);
      warnings.push(...ctx.warnings!);
      for (const b of ctx.blocked) warnings.push(`Not loaded: ${b === 'data: image' ? 'an unsupported embedded image' : `remote image from ${hostOf(b)}`}`);
      const toc = tocHeadings(rendered.headings);
      const printWith = (pages?: Record<string, number>) => print(browser, async page => {
        page.on('pageerror', e => warnings.push(`The page reported an error: ${(e as Error).message}`));
        await serve(page, {
          repo, htmlDoc: false, used, blocked, allowed: ctx.files!,
          index: buildPage({ title, html: rendered.html, headings: rendered.headings, prov, team: opts.team, pages }),
        });
        await page.goto(`${ORIGIN}/index.html`, { waitUntil: 'load', timeout: PRINT_TIMEOUT_MS });
        await page.waitForFunction('window.__ready || window.__failed', { timeout: PRINT_TIMEOUT_MS });
        const failed = await page.evaluate('window.__failed') as string | undefined;
        if (failed) throw new PdfError(`A diagram or formula could not be drawn: ${failed}`, 422);
      });
      if (toc.length === 0) bytes = await printWith();
      else {
        // Two passes: the first finds each heading's page, the second prints the real numbers on the contents page.
        const ids = toc.map(h => h.id);
        const pages = await headingPages(await printWith(), ids);
        bytes = await printWith(pages);
        const check = await headingPages(bytes, ids);
        const moved = ids.filter(id => check[id] !== pages[id]);
        if (moved.length) throw new PdfError('The contents page numbers moved while printing. Try again; if this keeps happening, report it.', 422);
      }
    }
    // A commit made while the PDF was printing would make the audit line wrong.
    const after = await readGitFacts(repo.root);
    if (after.commit !== facts.commit) throw new PdfError('The repository changed while the PDF was being made. Try again.', 422);
  } finally { await browser.close(); }

  if (opts.strict && prov.status !== 'clean') throw new PdfError(`Refused by --strict: the document or something it uses has uncommitted changes. ${warnings.find(w => w.startsWith('Draft:')) ?? ''}`.trim(), 422);
  if (!repo.hasId) warnings.push(`${repo.name} has no .docs.yaml id, so its folder name is used in the PDF. Add an id so the PDF stays traceable if the folder is renamed.`);
  for (const b of blocked) warnings.push(`Blocked: ${b}`);
  const unique = [...new Set(warnings)];
  const shown = unique.slice(0, MAX_WARNINGS);
  if (unique.length > shown.length) shown.push(`…and ${unique.length - shown.length} more`);
  return {
    bytes: await stamp(bytes, title, prov), title, prov, warnings: shown,
    filename: `${path.posix.basename(rel).replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '_') || 'document'}.pdf`,
  };
}

function hostOf(u: string) { try { return new URL(u.startsWith('//') ? `https:${u}` : u).host || u; } catch { return u; } }

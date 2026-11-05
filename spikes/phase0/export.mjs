// Phase 0 spike: Markdown/AsciiDoc/HTML to PDF through the pinned engine.
// Throwaway code. Its findings feed Phase 4; it is not the production PDF service.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, extname, join, relative, resolve, basename, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { computeExecutablePath } from '@puppeteer/browsers';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeKatex from 'rehype-katex';
import rehypeSlug from 'rehype-slug';
import rehypeStringify from 'rehype-stringify';
import katex from 'katex';
import * as adocModule from '@asciidoctor/core';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const nm = (...p) => join(ROOT, 'node_modules', ...p);
const ORIGIN = 'http://docs.invalid';
const ROUTES = {
  'fonts/inter': nm('@fontsource/inter/files'),
  'fonts/jetbrains': nm('@fontsource/jetbrains-mono/files'),
  katex: nm('katex/dist'),
  mermaid: nm('mermaid/dist'),
  pagedjs: nm('pagedjs/dist'),
  style: join(ROOT, 'pdf-style'),
};
const MIME = { '.css': 'text/css', '.js': 'text/javascript', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.html': 'text/html' };
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cssStr = s => JSON.stringify(String(s)).replace(/\\"/g, '\\22 ');

export function enginePath() {
  const { browser, buildId } = JSON.parse(readFileSync(join(ROOT, 'engine.json'), 'utf8'));
  return computeExecutablePath({ browser, buildId, cacheDir: join(ROOT, '.engine') });
}

function git(cwd, ...args) {
  return execFileSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.hooksPath=/dev/null', '-C', cwd, ...args],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

export function readProvenance(file, deps = []) {
  const dir = dirname(file);
  let root;
  try { root = git(dir, 'rev-parse', '--show-toplevel'); }
  catch { throw new Error(`${file} is not in a git repository, so its source can't be identified.`); }
  let commit;
  try { commit = git(root, 'rev-parse', 'HEAD'); } catch { throw new Error(`${root} has no commits yet.`); }
  let branch = 'detached';
  try { branch = git(root, 'symbolic-ref', '--short', 'HEAD'); } catch {}
  const tag = git(root, 'tag', '--points-at', 'HEAD').split('\n').filter(Boolean).join(', ');
  const paths = [file, ...deps].map(p => relative(root, p));
  const dirty = git(root, 'status', '--porcelain', '--', ...paths) !== '';
  const cfg = join(root, '.docs.yaml');
  const id = existsSync(cfg) ? readFileSync(cfg, 'utf8').match(/^id:\s*(\S+)/m)?.[1] : undefined;
  return { repo: id ?? basename(root), repoIdSource: id ? '.docs.yaml' : 'folder', path: relative(root, file).split(sep).join('/'), commit, branch, tag, status: dirty ? 'draft' : 'clean' };
}

async function renderMarkdown(src) {
  const body = src.replace(/^---\n[\s\S]*?\n---\n/, '');
  const html = String(await unified().use(remarkParse).use(remarkGfm).use(remarkMath).use(remarkRehype)
    .use(rehypeSlug).use(rehypeKatex, { output: 'html' }).use(rehypeStringify).process(body));
  const title = html.match(/<h1[^>]*>(.*?)<\/h1>/s)?.[1]?.replace(/<[^>]+>/g, '') ?? 'Untitled';
  return { title, html: html.replace(/<h1[^>]*>.*?<\/h1>/s, '')
    .replace(/<pre><code class="language-mermaid">([\s\S]*?)<\/code><\/pre>/g, '<pre class="mermaid">$1</pre>') };
}

async function renderAsciidoc(file) {
  const doc = await adocModule.loadFile(file, { safe: 'safe', base_dir: dirname(file) });
  const tex = (s, displayMode) => katex.renderToString(s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'), { displayMode, output: 'html', throwOnError: false });
  const html = (await doc.convert())
    .replace(/\\\[([\s\S]*?)\\\]/g, (_, s) => tex(s, true))
    .replace(/\\\(([\s\S]*?)\\\)/g, (_, s) => tex(s, false))
    .replace(/<pre class="[^"]*"><code class="language-mermaid"[^>]*>([\s\S]*?)<\/code><\/pre>/g, '<pre class="mermaid">$1</pre>');
  return { title: await doc.getDocumentTitle({ sanitize: true }), html };
}

const headingsOf = html => [...html.matchAll(/<h([23]) id="([^"]+)"[^>]*>(.*?)<\/h\1>/gs)]
  .map(m => ({ level: +m[1], id: m[2], text: m[3].replace(/<[^>]+>/g, '') }));

function footerCss(prov, title) {
  const line = [prov.repo, prov.path, prov.branch, prov.tag, prov.commit.slice(0, 12)].filter(Boolean).join(' · ');
  const small = 'font: 400 7pt Inter, sans-serif; color: #5d6878;';
  return `@page { size: A4; margin: 20mm 20mm 19mm;
    @top-left { content: ${cssStr(title)}; ${small} }
    @bottom-left { content: ${cssStr(line)}; ${small} }
    @bottom-right { content: counter(page) " / " counter(pages); ${small} } }
  @page :first { @top-left { content: none } @bottom-right { content: none } }`;
}

function pageHtml({ title, html, headings, prov, pages, paged }) {
  const toc = headings.map(h => `<li class="l${h.level}"><a href="#${esc(h.id)}"><span class="t">${esc(h.text)}</span><span class="p"${paged ? ` data-href="#${esc(h.id)}"` : ''}>${paged ? '' : pages?.[h.id] ?? '000'}</span></a></li>`).join('');
  const meta = [['Repository', prov.repo], ['Document', prov.path], ['Branch', prov.branch], ['Tag', prov.tag], ['Commit', prov.commit]].filter(([, v]) => v);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="stylesheet" href="/katex/katex.min.css"><link rel="stylesheet" href="/style/official.css">
<style>${footerCss(prov, title)}
${paged ? '.toc .p::after { content: target-counter(attr(data-href url), page); }' : ''}</style>
${paged ? '<script>window.PagedConfig = { auto: false };</script><script src="/pagedjs/paged.polyfill.min.js"></script>' : ''}
<script src="/mermaid/mermaid.min.js"></script></head><body>
${prov.status === 'draft' ? '<div class="draft-mark">DRAFT</div>' : ''}
<section class="cover"><div class="org">Acme Ltd</div><h1>${esc(title)}</h1>
<dl>${meta.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl></section>
<nav class="toc"><h2>Contents</h2><ol>${toc}</ol></nav>
<main>${html}</main>
<script>(async () => {
  await Promise.all(['400 16px Inter', '600 16px Inter', '700 16px Inter', '16px "JetBrains Mono"'].map(f => document.fonts.load(f)));
  mermaid.initialize({ startOnLoad: false, theme: 'neutral', securityLevel: 'strict', fontFamily: 'Inter, sans-serif' });
  await mermaid.run();
  await document.fonts.ready;
  ${paged ? 'await window.PagedPolyfill.preview();' : ''}
  window.__ready = true;
})().catch(e => { window.__failed = String(e); });</script></body></html>`;
}

function serve(page, { index, docRoot, used, blocked }) {
  return page.setRequestInterception(true).then(() => page.on('request', async req => {
    const url = new URL(req.url());
    if (url.protocol === 'data:') return req.continue();
    if (url.origin !== ORIGIN) { blocked.push(req.url()); return req.abort('blockedbyclient'); }
    const p = decodeURIComponent(url.pathname).slice(1);
    if (p === 'index.html' && index) return req.respond({ status: 200, contentType: 'text/html', body: index });
    let file;
    for (const [k, dir] of Object.entries(ROUTES)) if (p.startsWith(k + '/')) file = resolve(dir, p.slice(k.length + 1));
    if (!file && docRoot) { file = resolve(docRoot, p); }
    const base = file && (Object.values(ROUTES).find(d => file.startsWith(d + sep)) ?? (file.startsWith(docRoot + sep) ? docRoot : null));
    if (!base || !existsSync(file)) { blocked.push(req.url()); return req.respond({ status: 404, body: '' }); }
    if (base === docRoot) used.add(file);
    return req.respond({ status: 200, contentType: MIME[extname(file)] ?? 'application/octet-stream', body: readFileSync(file) });
  }));
}

async function destinations(pdfBytes, headings) {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(pdfBytes), verbosity: 0 }).promise;
  const pages = {};
  for (const h of headings) {
    const dest = await doc.getDestination(h.id);
    if (!dest) throw new Error(`No PDF destination for heading ${h.id}`);
    pages[h.id] = (await doc.getPageIndex(dest[0])) + 1;
  }
  return pages;
}

async function printPage(browser, opts, prepare) {
  const page = await browser.newPage();
  try {
    await prepare(page);
    return Buffer.from(await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true, timeout: 120000 }));
  } finally { await page.close(); }
}

async function stamp(bytes, { title, prov }) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  pdf.setTitle(title, { showInWindowTitleBar: true });
  pdf.setSubject(`${prov.repo}/${prov.path}`);
  pdf.setKeywords([prov.repo, prov.branch, prov.tag, prov.commit].filter(Boolean));
  pdf.setCreator('docs-tool');
  const info = pdf.context.lookup(pdf.context.trailerInfo.Info);
  for (const [k, v] of Object.entries({ DocsRepo: prov.repo, DocsPath: prov.path, DocsCommit: prov.commit, DocsBranch: prov.branch, DocsTag: prov.tag, DocsStatus: prov.status }))
    info.set(PDFName.of(k), PDFString.of(v));
  return Buffer.from(await pdf.save({ useObjectStreams: false }));
}

export async function exportPdf(input, output, { strict = false, paged = false } = {}) {
  const file = resolve(input);
  const started = Date.now();
  const ext = extname(file).toLowerCase();
  const docRoot = dirname(file);
  const browser = await puppeteer.launch({ executablePath: enginePath(), headless: 'shell',
    args: ['--font-render-hinting=none', '--disable-lcd-text', '--force-device-scale-factor=1', ...(process.env.DOCS_NO_SANDBOX ? ['--no-sandbox'] : [])] });
  const used = new Set(), blocked = [];
  try {
    let bytes, title, prov;
    if (ext === '.html' || ext === '.htm') {
      prov = readProvenance(file);
      const src = readFileSync(file, 'utf8');
      title = src.match(/<title>(.*?)<\/title>/is)?.[1] ?? basename(file);
      bytes = await printPage(browser, {}, async page => {
        await page.setJavaScriptEnabled(false);
        await serve(page, { docRoot, used, blocked });
        await page.goto(`${ORIGIN}/${basename(file)}`, { waitUntil: 'networkidle0' });
        await page.addStyleTag({ content: `@font-face { font-family: Inter; src: url(/fonts/inter/inter-latin-400-normal.woff2) format("woff2"); font-weight: 400; }
          ${footerCss(prov, title).replace(/@page :first[^]*$/, '')}` });
        if (prov.status === 'draft') await page.addStyleTag({ content: `body::before { content: "DRAFT"; position: fixed; top: 110mm; left: 0; right: 0; text-align: center; font: 700 96pt Inter, sans-serif; color: rgba(190,30,30,.11); transform: rotate(-32deg); }` });
        await page.evaluate(() => document.fonts.load('400 7pt Inter'));
      });
    } else {
      const r = ext === '.md' ? await renderMarkdown(readFileSync(file, 'utf8')) : await renderAsciidoc(file);
      title = r.title;
      const headings = headingsOf(r.html);
      prov = readProvenance(file);
      const print = pages => printPage(browser, {}, async page => {
        page.on('pageerror', e => console.error('page error:', e.message));
        await serve(page, { index: pageHtml({ ...r, title, headings, prov, pages, paged }), docRoot, used, blocked });
        await page.goto(`${ORIGIN}/index.html`, { waitUntil: 'load' });
        await page.waitForFunction('window.__ready || window.__failed', { timeout: 120000 });
        const failed = await page.evaluate('window.__failed');
        if (failed) throw new Error(failed);
      });
      if (paged) bytes = await print();
      else {
        const first = await print();                       // Pass 1: placeholder numbers.
        const pages = await destinations(first, headings); // Read real pages from named destinations.
        bytes = await print(pages);                        // Pass 2: real numbers.
        const check = await destinations(bytes, headings);
        const moved = headings.filter(h => check[h.id] !== pages[h.id]);
        if (moved.length) throw new Error(`TOC numbers moved between passes: ${moved.map(h => h.id)}`);
      }
    }
    prov = readProvenance(file, [...used]);  // Re-check against every local file the render used.
    if (strict && prov.status !== 'clean') throw new Error('Draft content refused by --strict.');
    if (prov.repoIdSource === 'folder') console.warn(`warning: ${prov.repo} has no .docs.yaml id; using the folder name.`);
    for (const u of blocked) console.warn(`warning: blocked ${u}`);
    const out = await stamp(bytes, { title, prov });
    mkdirSync(dirname(resolve(output)), { recursive: true });
    writeFileSync(output, out);
    return { output, bytes: out.length, ms: Date.now() - started, sha256: createHash('sha256').update(out).digest('hex'), prov, blocked };
  } finally { await browser.close(); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const flag = f => { const i = args.indexOf(f); if (i >= 0) args.splice(i, 1); return i >= 0; };
  const strict = flag('--strict'), paged = flag('--paged');
  const [input, output] = args;
  exportPdf(input, output, { strict, paged }).then(r => console.log(JSON.stringify(r, null, 1)))
    .catch(e => { console.error(`error: ${e.message}`); process.exitCode = 1; });
}

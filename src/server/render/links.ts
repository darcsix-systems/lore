import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { Element, Root } from 'hast';
import { visit } from 'unist-util-visit';
import { resolveSafe } from '../paths.ts';
import { assetType, docKind } from '../kinds.ts';
import type { CheckProblem, RenderContext } from './types.ts';

const SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/;
const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

/** The real repo-relative path of a file that exists, or null. */
async function locate(rootReal: string, rel: string): Promise<string | null> {
  try { const { abs, rel: real } = await resolveSafe(rootReal, rel); return (await stat(abs)).isFile() ? real : null; }
  catch { return null; }
}
const exists = async (rootReal: string, rel: string) => (await locate(rootReal, rel)) !== null;

/** In a PDF a link to another document or file goes nowhere, so it becomes plain text. */
function unlink(el: Element) { delete el.properties.href; }

type Target = { rel: string; fragment: string } | 'outside';

/** Resolves a link written in a document to a repo-relative path. */
function resolveLink(ctx: RenderContext, href: string): Target {
  const m = href.match(/^([^?#]*)(\?[^#]*)?(#.*)?$/);
  let target: string;
  try { target = decodeURIComponent(m?.[1] ?? ''); } catch { return 'outside'; }
  const fragment = m?.[3] ?? '';
  const joined = target.startsWith('/')
    ? path.posix.normalize(target.slice(1))
    : path.posix.normalize(path.posix.join(path.posix.dirname(ctx.docPath), target));
  if (joined === '..' || joined.startsWith('../') || path.posix.isAbsolute(joined)) return 'outside';
  return { rel: joined === '.' ? '' : joined, fragment };
}

/** Records a problem for `lore check`, with the source line when the tree carries one. */
function report(ctx: RenderContext, el: Element, kind: CheckProblem['kind'], message: string, severity: CheckProblem['severity'] = 'error') {
  ctx.problems?.push({ severity, kind, message, line: ctx.lineNumbers ? el.position?.start.line : undefined });
}
const askFragment = (ctx: RenderContext, el: Element, repoId: string, rel: string, fragment: string) => {
  if (ctx.refs && fragment.length > 1) ctx.refs.push({ repoId, rel, fragment: fragment.slice(1), line: ctx.lineNumbers ? el.position?.start.line : undefined });
};

function broken(ctx: RenderContext, el: Element, why: string, kind: CheckProblem['kind'] = 'link', severity: CheckProblem['severity'] = 'error') {
  report(ctx, el, kind, why, severity);
  delete el.properties.href;
  const cls = Array.isArray(el.properties.className) ? el.properties.className : [];
  el.properties.className = [...cls, 'broken-link'];
  el.properties.title = why;
}

/** repo://<id>/<path>#fragment: a link into another open repository. */
async function crossRepo(ctx: RenderContext, el: Element, href: string) {
  const m = href.match(/^repo:\/\/([^/?#]+)(?:\/([^?#]*))?(?:\?[^#]*)?(#.*)?$/i);
  if (!m) return broken(ctx, el, 'Not a valid repo:// link', 'repo-link');
  let id: string, rel: string;
  try { id = decodeURIComponent(m[1]!); rel = path.posix.normalize(decodeURIComponent(m[2] ?? '')); } catch { return broken(ctx, el, 'Not a valid repo:// link', 'repo-link'); }
  if (rel === '..' || rel.startsWith('../') || path.posix.isAbsolute(rel)) return broken(ctx, el, 'Link leaves the repository', 'repo-link');
  if (rel === '.') rel = '';
  if (ctx.target === 'pdf') return unlink(el);
  const target = ctx.repos?.find(id);
  if (!target) {
    const clone = ctx.repos?.missing(id);
    // Not being able to see the other repo is not the document's fault, so this is a warning.
    return broken(ctx, el, clone ? `${id} is not cloned on this machine. To read it, run: ${clone}` : `Repository ${id} is not open`, 'repo-link', 'warning');
  }
  const fragment = m[3] ?? '';
  if (!docKind(rel)) return broken(ctx, el, 'A repo:// link must point to a document', 'repo-link');
  if (!(await exists(target.root, rel))) return broken(ctx, el, `Not found: ${id}/${rel}`, 'repo-link');
  askFragment(ctx, el, target.id, rel, fragment);
  el.properties.href = `/view/${encodeURIComponent(target.id)}/${enc(rel)}${fragment}`;
  el.properties.dataDoc = '';
}

/** Points links and images at the app, and refuses to load remote resources. */
export function rewriteLinks(ctx: RenderContext) {
  return async (tree: Root) => {
    const jobs: Array<() => Promise<void>> = [];
    visit(tree, 'element', (el: Element, index, parent) => {
      if (el.tagName === 'a' && typeof el.properties.href === 'string') {
        const href = el.properties.href;
        jobs.push(async () => {
          if (href.startsWith('#')) { el.properties.dataAnchor = ''; askFragment(ctx, el, ctx.repoId, ctx.docPath, href); return; }
          if (href.startsWith('//')) return broken(ctx, el, 'Protocol-relative link removed', 'link', 'warning');
          const scheme = href.match(SCHEME)?.[1]?.toLowerCase();
          if (scheme === 'repo') return crossRepo(ctx, el, href);
          if (scheme) {
            if (scheme === 'http' || scheme === 'https') { el.properties.target = '_blank'; el.properties.rel = ['noopener', 'noreferrer']; }
            return;
          }
          const t = resolveLink(ctx, href);
          if (t === 'outside') return broken(ctx, el, 'Link leaves the repository');
          if (ctx.target === 'pdf') {
            if (!(await exists(ctx.rootReal, t.rel))) { ctx.warnings?.push(`A link points to a file that does not exist: ${t.rel}`); report(ctx, el, 'link', `Not found: ${t.rel}`); }
            else if (docKind(t.rel)) askFragment(ctx, el, ctx.repoId, t.rel, t.fragment);
            return unlink(el);
          }
          if (docKind(t.rel)) {
            if (!(await exists(ctx.rootReal, t.rel))) return broken(ctx, el, `Not found: ${t.rel}`);
            askFragment(ctx, el, ctx.repoId, t.rel, t.fragment);
            el.properties.href = `/view/${encodeURIComponent(ctx.repoId)}/${enc(t.rel)}${t.fragment}`;
            el.properties.dataDoc = '';
          } else if (assetType(t.rel)) {
            if (!(await exists(ctx.rootReal, t.rel))) return broken(ctx, el, `Not found: ${t.rel}`);
            el.properties.href = `/api/asset/${encodeURIComponent(ctx.repoId)}/${enc(t.rel)}`;
            el.properties.target = '_blank';
          } else {
            broken(ctx, el, 'This file type is not served, so the link cannot be followed');
          }
        });
      } else if (el.tagName === 'img') {
        const src = typeof el.properties.src === 'string' ? el.properties.src : '';
        jobs.push(async () => {
          const replace = (text: string, title: string) => {
            if (!parent || index === undefined) return;
            parent.children[index] = { type: 'element', tagName: 'span', properties: { className: ['blocked-image'], title },
              children: [{ type: 'text', value: text }] };
          };
          if (src.startsWith('data:')) {
            if (DATA_IMAGE.test(src)) return;
            ctx.blocked.push('data: image'); report(ctx, el, 'image', 'This data URI is not an allowed image'); return replace('[image blocked]', 'This data URI is not an allowed image');
          }
          const scheme = src.match(SCHEME)?.[1];
          if (scheme || src.startsWith('//')) {
            ctx.blocked.push(src);
            report(ctx, el, 'remote', `Remote image is not loaded: ${src}`, 'warning');
            let host = src; try { host = new URL(src.startsWith('//') ? `https:${src}` : src).host; } catch { /* keep raw */ }
            return replace(`[remote image blocked: ${host}]`, src);
          }
          const t = resolveLink(ctx, src);
          const real = t === 'outside' || !assetType(t.rel) ? null : await locate(ctx.rootReal, t.rel);
          if (t === 'outside' || real === null) {
            ctx.warnings?.push(`Image not found: ${src}`);
            report(ctx, el, 'image', `Image not found: ${src}`);
            return replace(`[image not found: ${src}]`, src);
          }
          if (ctx.target === 'pdf') { ctx.files?.add(real); el.properties.src = `/doc/${enc(real)}`; return; }
          el.properties.src = `/api/asset/${encodeURIComponent(ctx.repoId)}/${enc(t.rel)}`;
          el.properties.loading = 'lazy';
          el.properties.decoding = 'async';
        });
      }
    });
    await Promise.all(jobs.map(j => j()));
  };
}

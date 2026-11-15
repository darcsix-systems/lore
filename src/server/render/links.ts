import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { Element, Root } from 'hast';
import { visit } from 'unist-util-visit';
import { PathError, resolveSafe } from '../paths.ts';
import { assetType, docKind } from '../kinds.ts';
import type { RenderContext } from './types.ts';

const SCHEME = /^([a-zA-Z][a-zA-Z0-9+.-]*):/;
const DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=]+$/;
const enc = (p: string) => p.split('/').map(encodeURIComponent).join('/');

async function exists(rootReal: string, rel: string): Promise<boolean> {
  try { const { abs } = await resolveSafe(rootReal, rel); return (await stat(abs)).isFile(); }
  catch (e) { if (e instanceof PathError) return false; return false; }
}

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

function broken(el: Element, why: string) {
  delete el.properties.href;
  const cls = Array.isArray(el.properties.className) ? el.properties.className : [];
  el.properties.className = [...cls, 'broken-link'];
  el.properties.title = why;
}

/** repo://<id>/<path>#fragment: a link into another open repository. */
async function crossRepo(ctx: RenderContext, el: Element, href: string) {
  const m = href.match(/^repo:\/\/([^/?#]+)(?:\/([^?#]*))?(?:\?[^#]*)?(#.*)?$/i);
  if (!m) return broken(el, 'Not a valid repo:// link');
  let id: string, rel: string;
  try { id = decodeURIComponent(m[1]!); rel = path.posix.normalize(decodeURIComponent(m[2] ?? '')); } catch { return broken(el, 'Not a valid repo:// link'); }
  if (rel === '..' || rel.startsWith('../') || path.posix.isAbsolute(rel)) return broken(el, 'Link leaves the repository');
  if (rel === '.') rel = '';
  const target = ctx.repos?.find(id);
  if (!target) {
    const clone = ctx.repos?.missing(id);
    return broken(el, clone ? `${id} is not cloned on this machine. To read it, run: ${clone}` : `Repository ${id} is not open`);
  }
  const fragment = m[3] ?? '';
  if (!docKind(rel)) return broken(el, 'A repo:// link must point to a document');
  if (!(await exists(target.root, rel))) return broken(el, `Not found: ${id}/${rel}`);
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
          if (href.startsWith('#')) { el.properties.dataAnchor = ''; return; }
          if (href.startsWith('//')) return broken(el, 'Protocol-relative link removed');
          const scheme = href.match(SCHEME)?.[1]?.toLowerCase();
          if (scheme === 'repo') return crossRepo(ctx, el, href);
          if (scheme) {
            if (scheme === 'http' || scheme === 'https') { el.properties.target = '_blank'; el.properties.rel = ['noopener', 'noreferrer']; }
            return;
          }
          const t = resolveLink(ctx, href);
          if (t === 'outside') return broken(el, 'Link leaves the repository');
          if (docKind(t.rel)) {
            if (!(await exists(ctx.rootReal, t.rel))) return broken(el, `Not found: ${t.rel}`);
            el.properties.href = `/view/${encodeURIComponent(ctx.repoId)}/${enc(t.rel)}${t.fragment}`;
            el.properties.dataDoc = '';
          } else if (assetType(t.rel)) {
            if (!(await exists(ctx.rootReal, t.rel))) return broken(el, `Not found: ${t.rel}`);
            el.properties.href = `/api/asset/${encodeURIComponent(ctx.repoId)}/${enc(t.rel)}`;
            el.properties.target = '_blank';
          } else {
            broken(el, 'This file type is not served');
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
            ctx.blocked.push('data: image'); return replace('[image blocked]', 'This data URI is not an allowed image');
          }
          const scheme = src.match(SCHEME)?.[1];
          if (scheme || src.startsWith('//')) {
            ctx.blocked.push(src);
            let host = src; try { host = new URL(src.startsWith('//') ? `https:${src}` : src).host; } catch { /* keep raw */ }
            return replace(`[remote image blocked: ${host}]`, src);
          }
          const t = resolveLink(ctx, src);
          if (t === 'outside' || !assetType(t.rel) || !(await exists(ctx.rootReal, t.rel))) {
            return replace(`[image not found: ${src}]`, src);
          }
          el.properties.src = `/api/asset/${encodeURIComponent(ctx.repoId)}/${enc(t.rel)}`;
          el.properties.loading = 'lazy';
          el.properties.decoding = 'async';
        });
      }
    });
    await Promise.all(jobs.map(j => j()));
  };
}

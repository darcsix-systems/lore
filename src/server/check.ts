// `docs check`: finds broken links, includes, images and anchors by rendering every document with the normal pipeline.
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { assetType } from './kinds.ts';
import { resolveSafe } from './paths.ts';
import { newContext, renderDocument, type RepoLookup } from './render/index.ts';
import type { AnchorRef, CheckProblem } from './render/types.ts';
import { buildTree, type Repo } from './repos.ts';
import type { TreeNode } from '../shared/api.ts';

const MAX_DOC_BYTES = 2_000_000;

export interface CheckIssue extends CheckProblem { repo: string; path: string }
export interface CheckResult { repo: string; name: string; documents: number; issues: CheckIssue[] }

const files = (nodes: TreeNode[]): TreeNode[] => nodes.flatMap(n => n.type === 'file' ? [n] : files(n.children ?? []));
const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const idsIn = (html: string) => new Set([...html.matchAll(/\s(?:id|name)=(?:"([^"]*)"|'([^']*)')/g)].map(m => unescape(m[1] ?? m[2] ?? '')));
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return s; } };

/** Local files an HTML document points at. Anything with a scheme, or a bare fragment, is left alone. */
function htmlTargets(html: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/\s(?:href|src)=(?:"([^"]*)"|'([^']*)')/gi)) {
    const v = unescape(m[1] ?? m[2] ?? '').trim();
    if (!v || v.startsWith('#') || v.startsWith('//') || /^[a-z][a-z0-9+.-]*:/i.test(v)) continue;
    const file = v.split(/[?#]/)[0]!;
    if (file) out.push(file);
  }
  return out;
}

/** Checks every document in the given repos. `lookup` resolves repo:// links, so give it every repo that is open. */
export async function checkRepos(repos: Repo[], lookup: RepoLookup): Promise<CheckResult[]> {
  const results: CheckResult[] = [];
  const anchors = new Map<string, Set<string>>();                // `${repo}\0${path}` -> ids in the rendered document
  const pending: Array<AnchorRef & { from: string; fromPath: string }> = [];

  for (const repo of repos) {
    const docs = files(await buildTree(repo));
    const issues: CheckIssue[] = [];
    const add = (rel: string, p: CheckProblem) => issues.push({ repo: repo.id, path: rel, ...p });

    for (const node of docs) {
      const rel = node.path;
      try {
        const { abs } = await resolveSafe(repo.root, rel);
        if ((await stat(abs)).size > MAX_DOC_BYTES) { add(rel, { severity: 'warning', kind: 'link', message: 'Too large to check' }); continue; }
        const source = await readFile(abs, 'utf8');
        if (node.kind === 'html') {
          anchors.set(`${repo.id}\0${rel}`, idsIn(source));
          for (const t of htmlTargets(source)) {
            const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), decode(t)));
            const ok = !target.startsWith('..') && await resolveSafe(repo.root, target).then(r => stat(r.abs).then(i => i.isFile()), () => false);
            if (!ok) add(rel, { severity: 'error', kind: assetType(t) ? 'image' : 'link', message: `Not found: ${t}` });
          }
          continue;
        }
        const ctx = newContext(repo.id, repo.root, rel, lookup);
        ctx.problems = []; ctx.refs = []; ctx.lineNumbers = node.kind === 'markdown';
        const result = await renderDocument(node.kind as 'markdown' | 'asciidoc', source, ctx);
        anchors.set(`${repo.id}\0${rel}`, idsIn(result.html));
        for (const p of ctx.problems) add(rel, p);
        for (const r of ctx.refs) pending.push({ ...r, from: repo.id, fromPath: rel });
      } catch (e) {
        add(rel, { severity: 'error', kind: 'link', message: `Could not be read or rendered: ${e instanceof Error ? e.message : e}` });
      }
    }
    results.push({ repo: repo.id, name: repo.name, documents: docs.length, issues });
  }

  // Anchors can only be checked once every document is rendered. A target that was not part of this run is skipped.
  for (const ref of pending) {
    const ids = anchors.get(`${ref.repoId}\0${ref.rel}`);
    if (!ids) continue;
    const wanted = decode(ref.fragment);
    if (ids.has(wanted) || ids.has(ref.fragment)) continue;
    results.find(r => r.repo === ref.from)?.issues.push({
      repo: ref.from, path: ref.fromPath, severity: 'error', kind: 'anchor', line: ref.line,
      message: `No heading or anchor "${wanted}" in ${ref.repoId === ref.from ? '' : `${ref.repoId}/`}${ref.rel}`,
    });
  }
  for (const r of results) r.issues.sort((a, b) => a.path.localeCompare(b.path) || (a.line ?? 0) - (b.line ?? 0) || a.message.localeCompare(b.message));
  return results;
}

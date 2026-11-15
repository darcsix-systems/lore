// Full-text search over the documents of the open repos. Read-only: it lists and reads files exactly as the viewer does.
import { readFile, stat } from 'node:fs/promises';
import MiniSearch from 'minisearch';
import type { DocKind, SearchResponse, SearchResult } from '../shared/api.ts';
import { treeFiles } from '../shared/tree.ts';
import { MAX_DOC_BYTES } from './kinds.ts';
import { resolveSafe } from './paths.ts';
import { buildTree, type Repo } from './repos.ts';

const MAX_BODY_CHARS = 300_000;
export const MAX_QUERY = 200;

export interface Extracted { title: string; headings: string; /** The headings in document order, as plain text. */ headingList: string[]; body: string }

const entities: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decodeEntities = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
  if (e[0] === '#') { const n = e[1]!.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' '; }
  return entities[e.toLowerCase()] ?? m;
});
/** Emphasis markers go; underscores inside a word (snake_case) stay, so identifiers read as written. */
const unemphasise = (s: string) => s.replace(/[*`~|]+/g, ' ').replace(/(^|[^\p{L}\p{N}])_+|_+(?=[^\p{L}\p{N}]|$)/gu, '$1 ');
const squash = (s: string) => s.replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();

/** Turns markup into the words a person would search for. Rough on purpose: it never renders anything. */
export function extractText(kind: DocKind, source: string, fallbackTitle: string): Extracted {
  const headings: string[] = [];
  let title = '';
  let body: string;

  if (kind === 'html') {
    title = decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(source)?.[1]?.replace(/<[^>]+>/g, '') ?? '').trim();
    for (const m of source.matchAll(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/gi)) headings.push(decodeEntities(m[1]!.replace(/<[^>]+>/g, '')).trim());
    body = decodeEntities(source.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]+>/g, ' '));
  } else if (kind === 'markdown') {
    let text = source.replace(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/, (_m, front: string) => { title = /^title:\s*(.+)$/m.exec(front)?.[1]?.trim().replace(/^["']|["']$/g, '') ?? ''; return ''; });
    text = text.replace(/^(```|~~~).*$/gm, '')                              // fence markers; the code itself stays searchable
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/<[^>\n]+>/g, ' ');
    for (const m of text.matchAll(/^#{1,6}[ \t]+(.+?)[ \t#]*$/gm)) headings.push(m[1]!.trim());
    body = decodeEntities(unemphasise(text.replace(/^#{1,6}[ \t]+/gm, '').replace(/^[ \t]*>[ \t]?/gm, '')));
  } else {
    let text = source.replace(/^\/\/\/\/[\s\S]*?^\/\/\/\/$/gm, '').replace(/^\/\/.*$/gm, '')
      .replace(/^:[\w-]+!?:.*$/gm, '')                                      // attribute entries
      .replace(/^include::.*$/gm, '')
      .replace(/^\[[^\]\n]*\]$/gm, '')                                      // [source,js] and similar
      .replace(/^(-{4,}|={4,}|\.{4,}|\+{4,}|\*{4,}|_{4,})$/gm, '')
      .replace(/(?:link|xref|image|mailto):[^\s[]*\[([^\]]*)\]/g, '$1')
      .replace(/<<[^,>]+,([^>]+)>>/g, '$1').replace(/<<([^>]+)>>/g, '$1');
    for (const m of text.matchAll(/^={1,6}[ \t]+(.+)$/gm)) headings.push(m[1]!.trim());
    title = headings[0] && /^=[ \t]/m.test(source) ? headings[0] : '';
    body = unemphasise(text.replace(/^={1,6}[ \t]+/gm, '')).replace(/#+/g, ' ');
  }
  const plain = headings.map(h => squash(unemphasise(decodeEntities(h)))).filter(Boolean);
  return { title: title || headings[0] || fallbackTitle, headings: plain.join('\n'), headingList: plain, body: squash(body).slice(0, MAX_BODY_CHARS) };
}

/** Where the first search term appears in the text, or -1. */
function firstMatch(body: string, terms: string[]): number {
  const lower = body.toLowerCase();
  let at = -1;
  for (const t of terms) { const i = lower.indexOf(t.toLowerCase()); if (i >= 0 && (at < 0 || i < at)) at = i; }
  return at;
}

/** The heading of the section that holds the first match (or the heading itself), so a result can open there. */
export function sectionHeading(body: string, headings: string[], terms: string[]): string | undefined {
  const at = firstMatch(body, terms);
  if (at < 0) return undefined;
  let cursor = 0, found: string | undefined;
  for (const h of headings) {
    const i = body.indexOf(h, cursor);
    if (i < 0) continue;                      // not found in the text (markup got in the way): skip it, keep going
    if (i > at) break;
    found = h; cursor = i + h.length;
  }
  return found;
}

/** A short excerpt around the first place a search term appears. */
export function snippet(body: string, terms: string[], radius = 90): string {
  const at = firstMatch(body, terms);
  if (at < 0) return body.slice(0, radius * 2).replace(/\s+/g, ' ').trim();
  let from = Math.max(0, at - radius), to = Math.min(body.length, at + radius);
  const wordStart = body.lastIndexOf(' ', from); if (wordStart >= 0 && from - wordStart < 20) from = wordStart + 1;
  return `${from > 0 ? '…' : ''}${body.slice(from, to).replace(/\s+/g, ' ').trim()}${to < body.length ? '…' : ''}`;
}

interface Entry { id: string; path: string; kind: DocKind; title: string; headings: string; headingList: string[]; body: string; sig: string }

const newIndex = () => new MiniSearch<Entry>({
  fields: ['title', 'headings', 'body', 'path'],
  storeFields: ['path', 'kind', 'title'],
  searchOptions: { boost: { title: 4, headings: 2, path: 1.5 }, prefix: true, fuzzy: (t: string) => (t.length > 4 ? 0.15 : false), combineWith: 'AND' },
  tokenize: s => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean),
});

/** One repo's index. Files are re-read only when their size or modified time changes. */
class RepoIndex {
  private index = newIndex();
  private entries = new Map<string, Entry>();
  private checkedAt = 0;
  private running: Promise<void> | null = null;

  constructor(private readonly repo: Repo) {}

  sync(): Promise<void> {
    if (this.running) return this.running;
    if (Date.now() - this.checkedAt < 2000) return Promise.resolve();
    this.running = this.refresh().finally(() => { this.checkedAt = Date.now(); this.running = null; });
    return this.running;
  }

  private async refresh() {
    const nodes = treeFiles(await buildTree(this.repo));
    const seen = new Set<string>();
    for (const node of nodes) {
      seen.add(node.path);
      let info, abs;
      try { ({ abs } = await resolveSafe(this.repo.root, node.path)); info = await stat(abs); } catch { continue; }
      if (!info.isFile() || info.size > MAX_DOC_BYTES) continue;
      const sig = `${info.size}:${info.mtimeMs}`;
      const old = this.entries.get(node.path);
      if (old?.sig === sig) continue;
      let source: string;
      try { source = await readFile(abs, 'utf8'); } catch { continue; }
      const kind = node.kind!;
      const ex = extractText(kind, source, node.name);
      const entry: Entry = { id: node.path, path: node.path, kind, ...ex, sig };
      if (old) this.index.replace(entry); else this.index.add(entry);
      this.entries.set(node.path, entry);
    }
    for (const [p, entry] of this.entries) if (!seen.has(p)) { this.index.discard(entry.id); this.entries.delete(p); }
  }

  search(query: string, limit: number): Array<{ entry: Entry; score: number; terms: string[] }> {
    return this.index.search(query).slice(0, limit).map(r => ({ entry: this.entries.get(r.id as string)!, score: r.score, terms: r.queryTerms }))
      .filter(r => r.entry);
  }
}

/** Indexes are kept per repo folder and built when first searched. */
export class SearchService {
  private readonly indexes = new Map<string, RepoIndex>();

  async search(repos: Repo[], query: string, limit = 30): Promise<SearchResponse> {
    const q = query.trim().slice(0, MAX_QUERY);
    if (!q) return { results: [], terms: [] };
    const hits: Array<{ score: number; body: string; headingList: string[]; result: Omit<SearchResult, 'snippet' | 'heading'> }> = [];
    const terms = new Set<string>();
    for (const repo of repos) {
      let idx = this.indexes.get(repo.root);
      if (!idx) this.indexes.set(repo.root, idx = new RepoIndex(repo));
      await idx.sync();
      for (const { entry, score, terms: t } of idx.search(q, limit)) {
        t.forEach(x => terms.add(x));
        hits.push({ score, body: entry.body, headingList: entry.headingList, result: { repo: repo.id, repoName: repo.name, path: entry.path, kind: entry.kind, title: entry.title } });
      }
    }
    hits.sort((a, b) => b.score - a.score);
    const termList = [...terms];
    const results = hits.slice(0, limit).map(h => ({ ...h.result, snippet: snippet(h.body, termList), heading: sectionHeading(h.body, h.headingList, termList) }));
    return { results, terms: termList };
  }
}

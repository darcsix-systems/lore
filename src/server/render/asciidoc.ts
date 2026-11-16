import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import * as asciidoctor from '@asciidoctor/core';
import { unified } from 'unified';
import rehypeParse from 'rehype-parse';
import rehypeSanitize from 'rehype-sanitize';
import rehypeSlug from 'rehype-slug';
import rehypeKatex from 'rehype-katex';
import rehypeStringify from 'rehype-stringify';
import type { Heading } from '../../shared/api.ts';
import { PathError, resolveSafe } from '../paths.ts';
import { schema } from './sanitize.ts';
import { rewriteLinks } from './links.ts';
import { highlightCode } from './highlight.ts';
import { collectHeadings } from './headings.ts';
import { mathFromDelimiters } from './math.ts';
import { KATEX_OPTIONS } from './markdown.ts';
import type { CheckProblem, RenderContext, RenderResult } from './types.ts';

const adoc = asciidoctor as any;
adoc.LoggerManager.setLogger(new adoc.NullLogger());

const MAX_INCLUDE_BYTES = 1_000_000;
const MAX_INCLUDE_DEPTH = 8;

const lineSpec = (spec: string): Set<number> | { from: number } | null => {
  const picked = new Set<number>();
  for (const part of spec.split(/[;,]/)) {
    const m = /^(-?\d+)(?:\.\.(-?\d+))?$/.exec(part.trim());
    if (!m) continue;
    const from = Number(m[1]);
    if (m[2] === undefined) picked.add(from);
    else if (Number(m[2]) < 0) return { from };
    else for (let i = from; i <= Number(m[2]); i++) picked.add(i);
  }
  return picked.size ? picked : null;
};

/** Handles lines=, tag= and tags= the way the built-in include does. */
function selectLines(lines: string[], attrs: Record<string, string>): { lines: string[]; first: number } {
  if (attrs.lines) {
    const spec = lineSpec(attrs.lines);
    if (spec) {
      const picked: string[] = []; let first = 0;
      lines.forEach((l, i) => {
        const keep = spec instanceof Set ? spec.has(i + 1) : i + 1 >= spec.from;
        if (keep) { if (!first) first = i + 1; picked.push(l); }
      });
      return { lines: picked, first: first || 1 };
    }
  }
  const raw = attrs.tag ?? attrs.tags;
  if (raw) {
    const wanted = new Map<string, boolean>();
    for (const t of raw.split(/[;,]/).map(x => x.trim()).filter(Boolean)) wanted.set(t.replace(/^!/, ''), !t.startsWith('!'));
    const active: string[] = []; const out: string[] = []; let first = 0;
    lines.forEach((l, i) => {
      const open = /\btag::([^\s[]+)\[\]/.exec(l), close = /\bend::([^\s[]+)\[\]/.exec(l);
      if (open) { active.push(open[1]!); return; }
      if (close) { const at = active.lastIndexOf(close[1]!); if (at >= 0) active.splice(at, 1); return; }
      const flags = active.map(a => wanted.get(a));
      const included = flags.includes(false) ? false
        : flags.includes(true) ? true
        : active.length ? (wanted.get('*') ?? wanted.get('**')) === true
        : wanted.get('**') === true;
      if (included) { if (!first) first = i + 1; out.push(l); }
    });
    return { lines: out, first: first || 1 };
  }
  return { lines, first: 1 };
}

/**
 * Replaces Asciidoctor's include handling. Includes are resolved from the real
 * path of the including file and must stay inside the repo, symlinks included.
 */
function makeRegistry(rootReal: string, docDir: string, files?: Set<string>, warnings?: string[], problems?: CheckProblem[]) {
  return adoc.Extensions.create('docs-includes', function (this: any) {
    this.includeProcessor(function (this: any) {
      this.handles(() => true);
      this.process(async (_doc: unknown, reader: any, target: string, attrs: Record<string, string>) => {
        const unresolved = (why: string) => {
          warnings?.push(`Include not resolved (${why}): ${target}`);
          problems?.push({ severity: 'error', kind: 'include', message: `Include not resolved (${why}): ${target}` });
          reader.pushInclude([`Unresolved include (${why}): ${target}`], null, null, 1, {});
        };
        if (reader.includeStack.length >= MAX_INCLUDE_DEPTH) return unresolved('too deep');
        if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(target)) return unresolved('remote includes are disabled');
        const fromDir: string = reader.file ? path.dirname(String(reader.file)) : docDir;
        const absolute = path.resolve(fromDir, target);
        const rel = path.relative(rootReal, absolute);
        if (rel.startsWith('..') || path.isAbsolute(rel)) return unresolved('outside the repository');
        try {
          const { abs, rel: safeRel } = await resolveSafe(rootReal, rel.split(path.sep).join('/'));
          const info = await stat(abs);
          if (!info.isFile() || info.size > MAX_INCLUDE_BYTES) return unresolved('not a readable file');
          const text = await readFile(abs, 'utf8');
          const { lines, first } = selectLines(text.split(/\r?\n/), attrs);
          const pushAttrs = { ...attrs };
          if (attrs.lines || attrs.tag || attrs.tags) pushAttrs['partial-option'] = '';
          files?.add(safeRel);
          reader.pushInclude(lines, abs, safeRel, first, pushAttrs);
        } catch (e) {
          unresolved(e instanceof PathError ? e.message.toLowerCase() : 'unreadable');
        }
      });
    });
  });
}

export async function renderAsciidoc(source: string, ctx: RenderContext): Promise<RenderResult> {
  const docDir = path.join(ctx.rootReal, path.posix.dirname(ctx.docPath));
  // Asciidoctor's own warnings are normally dropped. `lore check` collects them with a logger of its own
  // for the length of this render; the check runs one document at a time, so they can't mix.
  const logger = ctx.problems ? adoc.MemoryLogger.create() : null;
  const previous = logger ? adoc.LoggerManager.getLogger() : null;
  if (logger) adoc.LoggerManager.setLogger(logger);
  let converted: string;
  let doc: any;
  try {
    doc = await adoc.load(source, {
      safe: 'safe',
      base_dir: ctx.rootReal,
      standalone: false,
      extension_registry: makeRegistry(ctx.rootReal, docDir, ctx.files, ctx.warnings, ctx.problems),
      attributes: {
        showtitle: '', sectlinks: '', experimental: '', stem: 'latexmath',
        // null both unsets and locks, so a document can't switch these back on.
        'data-uri': null,           // would inline files, bypassing the repo checks
        'allow-uri-read': null,
        'source-highlighter': null,
      },
    });
    converted = await doc.convert();
  } finally {
    if (previous) adoc.LoggerManager.setLogger(previous);
  }
  for (const m of logger?.getMessages() ?? []) {
    const text = String(m.getText?.() ?? m.message?.text ?? m.message ?? '');
    const severity = String(m.getSeverity?.() ?? m.severity ?? '');
    const line = m.getSourceLocation?.()?.getLineNumber?.();
    if (text) ctx.problems?.push({ severity: /ERROR|FATAL/.test(severity) ? 'error' : 'warning', kind: 'asciidoc', message: text, line: typeof line === 'number' ? line : undefined });
  }
  const headings: Heading[] = [];

  const file = await unified()
    .use(rehypeParse, { fragment: true })
    .use(rehypeSanitize, schema)         // everything after this point is trusted code
    .use(rehypeSlug)
    .use(mathFromDelimiters)
    .use(rewriteLinks, ctx)
    .use(rehypeKatex, KATEX_OPTIONS)
    .use(highlightCode, ctx)
    .use(collectHeadings, headings)
    .use(rehypeStringify)
    .process(converted);

  const docTitle = await doc.getDocumentTitle?.();
  const title = (typeof docTitle === 'string' && docTitle) || headings.find(h => h.level === 1)?.text || path.posix.basename(ctx.docPath);
  return { title, html: String(file), headings, blocked: ctx.blocked };
}

import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import remarkRehype from 'remark-rehype';
import rehypeRaw from 'rehype-raw';
import rehypeSanitize from 'rehype-sanitize';
import rehypeSlug from 'rehype-slug';
import rehypeKatex from 'rehype-katex';
import rehypeStringify from 'rehype-stringify';
import type { Root as MdRoot } from 'mdast';
import type { Root as HastRoot } from 'hast';
import { visit } from 'unist-util-visit';
import path from 'node:path';
import type { Heading } from '../../shared/api.ts';
import { schema } from './sanitize.ts';
import { rewriteLinks } from './links.ts';
import { highlightCode } from './highlight.ts';
import { collectHeadings } from './headings.ts';
import type { RenderContext, RenderResult } from './types.ts';

export const KATEX_OPTIONS = { output: 'htmlAndMathml', throwOnError: false, strict: 'ignore', maxExpand: 500 } as const;

/** Trusted step, after sanitising: records where each top-level block starts in the source. */
const markSourceLines = (ctx: RenderContext) => () => (tree: HastRoot) => {
  if (!ctx.sourceLines) return;
  for (const node of tree.children) {
    const line = node.type === 'element' ? node.position?.start.line : undefined;
    if (node.type === 'element' && line) node.properties = { ...node.properties, dataSourceLine: String(line) };
  }
};

export async function renderMarkdown(source: string, ctx: RenderContext): Promise<RenderResult> {
  const headings: Heading[] = [];
  let frontTitle: string | undefined;

  // Removes the front matter block, remembering its title.
  const stripFrontMatter = () => (tree: MdRoot) => {
    visit(tree, 'yaml', (node, index, parent) => {
      const m = /^title:\s*(.+)$/m.exec((node as { value: string }).value);
      if (m) frontTitle = m[1]!.trim().replace(/^["']|["']$/g, '');
      if (parent && index !== undefined) parent.children.splice(index, 1);
      return index;
    });
  };

  const file = await unified()
    .use(remarkParse).use(remarkFrontmatter, ['yaml']).use(remarkGfm).use(remarkMath)
    .use(stripFrontMatter)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSanitize, schema)         // everything after this point is trusted code
    .use(rehypeSlug)
    .use(markSourceLines(ctx))
    .use(rewriteLinks, ctx)
    .use(rehypeKatex, KATEX_OPTIONS)
    .use(highlightCode, ctx)
    .use(collectHeadings, headings)
    .use(rehypeStringify)
    .process(source);

  const title = frontTitle ?? headings.find(h => h.level === 1)?.text ?? path.posix.basename(ctx.docPath);
  return { title, html: String(file), headings, blocked: ctx.blocked };
}

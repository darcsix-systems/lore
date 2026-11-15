import type { DocKind } from '../../shared/api.ts';
import { renderAsciidoc } from './asciidoc.ts';
import { renderMarkdown } from './markdown.ts';
import type { RenderContext, RenderResult, RepoLookup } from './types.ts';

export type { RenderContext, RenderResult, RepoLookup } from './types.ts';

export function newContext(repoId: string, rootReal: string, docPath: string, repos?: RepoLookup, target: 'screen' | 'pdf' = 'screen'): RenderContext {
  return { repoId, rootReal, docPath, blocked: [], repos, target, files: new Set(), warnings: [] };
}

export function renderDocument(kind: Exclude<DocKind, 'html'>, source: string, ctx: RenderContext): Promise<RenderResult> {
  return kind === 'markdown' ? renderMarkdown(source, ctx) : renderAsciidoc(source, ctx);
}

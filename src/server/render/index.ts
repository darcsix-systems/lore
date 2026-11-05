import type { DocKind } from '../../shared/api.ts';
import { renderAsciidoc } from './asciidoc.ts';
import { renderMarkdown } from './markdown.ts';
import type { RenderContext, RenderResult } from './types.ts';

export type { RenderContext, RenderResult } from './types.ts';

export function newContext(repoId: string, rootReal: string, docPath: string): RenderContext {
  return { repoId, rootReal, docPath, blocked: [] };
}

export function renderDocument(kind: Exclude<DocKind, 'html'>, source: string, ctx: RenderContext): Promise<RenderResult> {
  return kind === 'markdown' ? renderMarkdown(source, ctx) : renderAsciidoc(source, ctx);
}

import type { Heading } from '../../shared/api.ts';

export interface RenderContext {
  repoId: string;
  /** Real path of the repo root. */
  rootReal: string;
  /** Repo-relative path of the document, with forward slashes. */
  docPath: string;
  /** Filled in while rendering: remote resources that were not loaded. */
  blocked: string[];
}
export interface RenderResult { title: string; html: string; headings: Heading[]; blocked: string[] }

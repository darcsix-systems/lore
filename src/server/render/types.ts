import type { Heading } from '../../shared/api.ts';

/** How a document finds the other open repos, for repo:// links. */
export interface RepoLookup {
  find(id: string): { id: string; root: string } | undefined;
  /** The clone command, for a team repo that has no local copy. */
  missing(id: string): string | undefined;
}
export interface RenderContext {
  repos?: RepoLookup;
  repoId: string;
  /** Real path of the repo root. */
  rootReal: string;
  /** Repo-relative path of the document, with forward slashes. */
  docPath: string;
  /** Filled in while rendering: remote resources that were not loaded. */
  blocked: string[];
}
export interface RenderResult { title: string; html: string; headings: Heading[]; blocked: string[] }

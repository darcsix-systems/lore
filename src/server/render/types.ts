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
  /** `screen` (the default) links into the app; `pdf` leaves nothing clickable that a PDF can't follow. */
  target?: 'screen' | 'pdf';
  /** Filled in while rendering: repo-relative files the document read (includes and images). */
  files?: Set<string>;
  /** Filled in while rendering: problems worth telling the person about. */
  warnings?: string[];
  /** Mark top-level blocks with their source line (`data-source-line`), for scroll sync in the editor. Markdown only. */
  sourceLines?: boolean;
}
export interface RenderResult { title: string; html: string; headings: Heading[]; blocked: string[] }

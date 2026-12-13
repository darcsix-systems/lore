// Types shared by the server and the browser client.
import type { ResolvedTheme } from './theme.ts';
export type DocKind = 'markdown' | 'asciidoc' | 'html';

export interface GitChange { path: string; code: string }
export interface GitState {
  commit: string | null;
  branch: string | null;
  detached: boolean;
  tags: string[];
  changed: GitChange[];
  truncated: boolean;
}
export type RepoTier = 'current' | 'session' | 'user';
export interface RepoInfo { id: string; name: string; isGit: boolean; tier: RepoTier; team: boolean; hasId: boolean }
/** A team repo with no local copy. The command is shown for the person to run; the tool never runs it. */
export interface NotClonedRepo { id: string; url: string; command: string }
export interface RepoOverview { workspace: string | null; notCloned: NotClonedRepo[]; problems: string[] }
export interface TreeNode {
  name: string;
  path: string;
  type: 'dir' | 'file';
  kind?: DocKind;
  children?: TreeNode[];
}
export interface Heading { level: number; id: string; text: string }
export type FileStatus = 'clean' | 'modified' | 'untracked' | 'unknown';

interface DocBase { repo: string; path: string; title: string; fileStatus: FileStatus }
export interface RenderedDoc extends DocBase {
  kind: 'markdown' | 'asciidoc';
  html: string;
  headings: Heading[];
  blocked: string[];
}
export interface HtmlDoc extends DocBase { kind: 'html'; rawUrl: string }
export type DocResponse = RenderedDoc | HtmlDoc;

export interface ThemeSummary { id: string; name: string; mode: 'dark' | 'light'; source: 'built-in' | 'user' }
export interface ThemeState {
  /** The theme to show right now, fully resolved. */
  current: ResolvedTheme;
  /** Which layer chose it. */
  source: 'session' | 'user' | 'team' | 'built-in';
  /** The person's own choice, if they made one. */
  selected: string | null;
  teamDefault: string | null;
  /** A theme chosen with --theme for this run only. */
  session: string | null;
  themes: ThemeSummary[];
  problems: string[];
}

/** The text of an editable document and the version it came from. */
export interface SourceResponse { repo: string; path: string; kind: 'markdown' | 'asciidoc'; source: string; hash: string }
export interface SaveResponse { path: string; hash: string }
/** Returned with status 409 when the file changed on disk after the editor loaded it. */
export interface ConflictResponse { error: string; conflict: { source: string; hash: string } }
export interface ImageResponse { /** Repo-relative path of the saved file. */ path: string; /** Path to write in the document. */ relative: string; type: string }
/** Messages on the change stream (`/api/events/...`). */
export interface ChangeEvent { doc: { hash: string } | null; git: string }

export interface SearchResult { repo: string; repoName: string; path: string; kind: DocKind; title: string; /** Plain text around the first match. Never HTML. */ snippet: string; /** The heading of the section that holds the match, as plain text, if there is one. */ heading?: string }
export interface SearchResponse { results: SearchResult[]; /** The words that matched, for highlighting. */ terms: string[] }

/** What the follow page (`lore lsp`) is told on its event stream. `rev` moves on whenever the text to show changes; `line` counts from 1. */
export interface FollowState {
  doc: { repo: string; path: string; kind: 'markdown' | 'asciidoc'; rev: number; line: number; lines: number } | null;
  /** The editor has gone: no more changes will come. */
  ended: boolean;
}
export interface FollowDocResponse { rev: number; doc: RenderedDoc }

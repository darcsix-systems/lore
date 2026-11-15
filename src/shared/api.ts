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

interface DocBase { repo: string; path: string; title: string; mtimeMs: number; fileStatus: FileStatus }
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

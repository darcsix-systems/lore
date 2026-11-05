// Types shared by the server and the browser client.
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
export interface RepoInfo { id: string; name: string; isGit: boolean }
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

export interface ThemeResponse {
  id: string;
  name: string;
  mode: 'dark' | 'light';
  tokens: Record<string, string>;
}

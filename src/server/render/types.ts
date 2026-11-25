import type { Heading } from '../../shared/api.ts';

/** How a document finds the other open repos, for repo:// links. */
export interface RepoLookup {
  find(id: string): { id: string; root: string } | undefined;
  /** The clone command, for a team repo that has no local copy. */
  missing(id: string): string | undefined;
}
/** A problem found while rendering, collected only when the caller (`lore check`) asks for them. */
export interface CheckProblem {
  severity: 'error' | 'warning';
  kind: 'link' | 'image' | 'include' | 'repo-link' | 'anchor' | 'asciidoc' | 'remote' | 'timeline' | 'timing' | 'register' | 'regmap' | 'memory' | 'block' | 'state' | 'logic';
  message: string;
  /** Line in the source file, when known (Markdown only). */
  line?: number;
}
/** A link to a place inside a document, to be checked once every document has been rendered. */
export interface AnchorRef { repoId: string; rel: string; fragment: string; line?: number }

/** A timeline block met while rendering. `error` is set when it could not be drawn, and then `id` and `title` are empty. */
export interface TimelineEntry { source: string; id: string; title: string; key: string; error?: string }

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
  /** When set, problems are added here (see CheckProblem). Leave unset for normal rendering. */
  problems?: CheckProblem[];
  /** When set, links to document fragments are added here, to be checked later. */
  refs?: AnchorRef[];
  /** When set, the source of each timeline block is added here, in document order (the number in `data-timeline`), for export. */
  timelines?: Array<TimelineEntry>;
  /** The same for timing diagrams (`data-timing`), in document order. */
  timings?: Array<TimelineEntry>;
  /** The same for register diagrams (`data-register`), in document order. */
  registers?: Array<TimelineEntry>;
  /** The same for register maps. They cannot be saved as files, so this only tells a caller how many there are. */
  regmaps?: Array<TimelineEntry>;
  /** The same for memory maps (`data-memory`), in document order. */
  memories?: Array<TimelineEntry>;
  /** The same for block diagrams (`data-block`) and state machines (`data-state`), in document order. */
  blocks?: Array<TimelineEntry>;
  states?: Array<TimelineEntry>;
  /** The same for logic diagrams (`data-logic`), in document order. */
  logics?: Array<TimelineEntry>;
  /** Positions in the HTML tree are lines of the source (true for Markdown), so problems can say where. */
  lineNumbers?: boolean;
}
export interface RenderResult { title: string; html: string; headings: Heading[]; blocked: string[] }

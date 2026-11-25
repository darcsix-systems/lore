// Help for writing a `block` or `state` block in the editor: colours, completion, a template to insert and a live check. The machinery
// is in diagramEditor.ts, shared with the other diagrams; this file says what a block diagram and a state machine are.
import { StreamLanguage, type StreamParser } from '@codemirror/language';
import type { CompletionSource } from '@codemirror/autocomplete';
import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { TimelineError as GraphErrorType } from '../shared/timeline/spec.ts';
import { KEYS, VALUES } from '../shared/graph/vocab.ts';
import { completion, contextAt as contextIn, diagnose, findBlocks, insertDiagram, isInfo, snippetCompletion, templateFor, type DiagramSpec, type DocKind } from './diagramEditor.ts';
import { registerParser } from './registerEditor.ts';

/** The YAML of both is coloured like that of a register diagram: keys, numbers, names of colours and strings. */
export const graphParser: StreamParser<{ quoted: boolean; bare: boolean; waveNext: boolean }> = { ...registerParser, name: 'graph' };
export const graphLanguage = StreamLanguage.define(graphParser);

const BLOCK_BODY = `title: \${1:System}
direction: right
blocks:
  - { name: \${2:CPU}, type: core }
  - { name: Bus }
  - { name: \${3:Memory}, type: memory, note: \${4:256 KB} }
links:
  - CPU <-> Bus: AXI
  - Bus -> Memory
\${}`;

const STATE_BODY = `title: \${1:Controller}
states:
  - \${2:Idle}
  - { name: Running, note: "entry / start" }
  - { name: Error, type: error }
transitions:
  - (*) -> Idle
  - Idle -> Running: \${3:start}
  - Running -> Idle: done
  - Running -> Error: fault
\${}`;

export const BLOCK_SPEC: DiagramSpec = {
  lang: 'block',
  keys: KEYS.block,
  sectionOfKey: { blocks: 'node', links: 'edge', style: 'style' },
  values: VALUES,
  dateKeys: new Set(),
  templateBody: BLOCK_BODY,
  snippetDetail: 'blocks joined by arrows',
  load: async () => {
    const { parseGraph } = await import('../shared/graph/spec.ts');
    const { TimelineError } = await import('../shared/timeline/spec.ts');
    return { parse: (s: string) => parseGraph(s, 'block'), isError: (e): e is GraphErrorType => e instanceof TimelineError };
  },
};

export const STATE_SPEC: DiagramSpec = {
  lang: 'state',
  keys: KEYS.state,
  sectionOfKey: { states: 'node', transitions: 'edge', style: 'style' },
  values: VALUES,
  dateKeys: new Set(),
  templateBody: STATE_BODY,
  snippetDetail: 'states and transitions',
  load: async () => {
    const { parseGraph } = await import('../shared/graph/spec.ts');
    const { TimelineError } = await import('../shared/timeline/spec.ts');
    return { parse: (s: string) => parseGraph(s, 'state'), isError: (e): e is GraphErrorType => e instanceof TimelineError };
  },
};

/** The server draws a fenced block as one of these when the first word of its info string is `block` or `state`, in any case. */
export const isBlockInfo = (info: string) => isInfo(info, 'block');
export const isStateInfo = (info: string) => isInfo(info, 'state');
export const findGraphBlocks = (doc: Text, kind: DocKind, lang: 'block' | 'state') => findBlocks(doc, kind, lang);
export const blockContextAt = (doc: Text, pos: number, kind: DocKind) => contextIn(BLOCK_SPEC, doc, pos, kind);
export const stateContextAt = (doc: Text, pos: number, kind: DocKind) => contextIn(STATE_SPEC, doc, pos, kind);
export const blockCompletion = (kind: DocKind): CompletionSource => completion(kind, BLOCK_SPEC);
export const stateCompletion = (kind: DocKind): CompletionSource => completion(kind, STATE_SPEC);
export const blockSnippetCompletion = (kind: DocKind): CompletionSource => snippetCompletion(kind, BLOCK_SPEC);
export const stateSnippetCompletion = (kind: DocKind): CompletionSource => snippetCompletion(kind, STATE_SPEC);
export const BLOCK_TEMPLATE: Record<DocKind, string> = { markdown: templateFor(BLOCK_SPEC, 'markdown'), asciidoc: templateFor(BLOCK_SPEC, 'asciidoc') };
export const STATE_TEMPLATE: Record<DocKind, string> = { markdown: templateFor(STATE_SPEC, 'markdown'), asciidoc: templateFor(STATE_SPEC, 'asciidoc') };
export const insertBlock = (view: EditorView, kind: DocKind) => insertDiagram(view, kind, BLOCK_SPEC);
export const insertState = (view: EditorView, kind: DocKind) => insertDiagram(view, kind, STATE_SPEC);
export const diagnoseBlocks = (doc: Text, kind: DocKind) => diagnose(doc, kind, BLOCK_SPEC);
export const diagnoseStates = (doc: Text, kind: DocKind) => diagnose(doc, kind, STATE_SPEC);

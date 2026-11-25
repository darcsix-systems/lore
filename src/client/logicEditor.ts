// Help for writing a `logic` block in the editor: colours, completion, a template to insert and a live check. The machinery is in
// diagramEditor.ts, shared with the other diagrams; this file says what a logic diagram is.
import { StreamLanguage, type StreamParser } from '@codemirror/language';
import type { CompletionSource } from '@codemirror/autocomplete';
import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { TimelineError as LogicErrorType } from '../shared/timeline/spec.ts';
import { KEYS, VALUES } from '../shared/logic/vocab.ts';
import { completion, contextAt as contextIn, diagnose, findBlocks, insertDiagram, isInfo, snippetCompletion, templateFor, type DiagramSpec, type DocKind } from './diagramEditor.ts';
import { registerParser } from './registerEditor.ts';

/** The YAML of a logic diagram is coloured like that of a register diagram: keys, numbers, names of colours and strings. */
export const logicParser: StreamParser<{ quoted: boolean; bare: boolean; waveNext: boolean }> = { ...registerParser, name: 'logic' };
export const logicLanguage = StreamLanguage.define(logicParser);

const BODY = `title: \${1:Select and register}
parts:
  - { kind: input, name: \${2:a}, width: 8 }
  - { kind: input, name: b, width: 8 }
  - { kind: input, name: sel }
  - { kind: input, name: clk }
  - { kind: mux, name: m, width: 8 }
  - { kind: dff, name: acc, width: 8 }
  - { kind: output, name: q, width: 8 }
wires:
  - a -> m.d0
  - b -> m.d1
  - sel -> m.s
  - m -> acc.d
  - clk -> acc.clk
  - acc -> q
\${}`;

export const LOGIC_SPEC: DiagramSpec = {
  lang: 'logic',
  keys: KEYS,
  sectionOfKey: { parts: 'part', wires: 'wire', style: 'style' },
  values: VALUES,
  dateKeys: new Set(),
  templateBody: BODY,
  snippetDetail: 'gates, registers and wires',
  load: async () => {
    const { parseLogic } = await import('../shared/logic/spec.ts');
    const { TimelineError } = await import('../shared/timeline/spec.ts');
    return { parse: parseLogic, isError: (e): e is LogicErrorType => e instanceof TimelineError };
  },
};

/** The server draws a fenced block as a logic diagram when the first word of its info string is `logic`, in any case. */
export const isLogicInfo = (info: string) => isInfo(info, 'logic');
export const findLogicBlocks = (doc: Text, kind: DocKind) => findBlocks(doc, kind, 'logic');
export const logicContextAt = (doc: Text, pos: number, kind: DocKind) => contextIn(LOGIC_SPEC, doc, pos, kind);
export const logicCompletion = (kind: DocKind): CompletionSource => completion(kind, LOGIC_SPEC);
export const logicSnippetCompletion = (kind: DocKind): CompletionSource => snippetCompletion(kind, LOGIC_SPEC);
export const LOGIC_TEMPLATE: Record<DocKind, string> = { markdown: templateFor(LOGIC_SPEC, 'markdown'), asciidoc: templateFor(LOGIC_SPEC, 'asciidoc') };
export const insertLogic = (view: EditorView, kind: DocKind) => insertDiagram(view, kind, LOGIC_SPEC);
export const diagnoseLogic = (doc: Text, kind: DocKind) => diagnose(doc, kind, LOGIC_SPEC);

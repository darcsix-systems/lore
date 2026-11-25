// Help for writing a `register` block in the editor: colours, completion, a template to insert and a live check. The
// machinery is in diagramEditor.ts, shared with `timeline` and `timing`; this file says what a register diagram is.
import { StreamLanguage, type StreamParser } from '@codemirror/language';
import type { CompletionSource } from '@codemirror/autocomplete';
import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { TimelineError as RegisterErrorType } from '../shared/timeline/spec.ts';
import { KEYS, VALUES } from '../shared/register/vocab.ts';
import { completion, contextAt as contextIn, diagnose, findBlocks, insertDiagram, isInfo, snippetCompletion, templateFor, type DiagramSpec, type DocKind } from './diagramEditor.ts';
import { timingParser } from './timingEditor.ts';

/**
 * The YAML of a register is coloured like that of a timing diagram: keys, numbers, names of colours and strings. (A timing
 * diagram's colourer also reads the `wave` key specially, which a register does not have, so that part never applies.)
 */
export const registerParser: StreamParser<{ quoted: boolean; bare: boolean; waveNext: boolean }> = { ...timingParser, name: 'register' };
export const registerLanguage = StreamLanguage.define(registerParser);

const BODY = `title: \${1:Control register}
bits: 16
fields:
  - { name: \${2:EN}, bits: 1, type: control, attr: \${3:RW} }
  - { name: \${4:MODE}, bits: 3, type: control, attr: RW }
  - { bits: 4 }
  - { name: \${5:DIV}, bits: 8, type: data, attr: RW }
\${}`;

export const REGISTER_SPEC: DiagramSpec = {
  lang: 'register',
  keys: KEYS,
  sectionOfKey: { fields: 'field', style: 'style' },
  values: VALUES,
  dateKeys: new Set(),
  templateBody: BODY,
  snippetDetail: 'fields of a register',
  load: async () => {
    const { parseRegister } = await import('../shared/register/spec.ts');
    const { TimelineError } = await import('../shared/timeline/spec.ts');
    return { parse: parseRegister, isError: (e): e is RegisterErrorType => e instanceof TimelineError };
  },
};

/** The server draws a fenced block as a register diagram when the first word of its info string is `register`, in any case. */
export const isRegisterInfo = (info: string) => isInfo(info, 'register');
export const findRegisterBlocks = (doc: Text, kind: DocKind) => findBlocks(doc, kind, 'register');
export const registerContextAt = (doc: Text, pos: number, kind: DocKind) => contextIn(REGISTER_SPEC, doc, pos, kind);
export const registerCompletion = (kind: DocKind): CompletionSource => completion(kind, REGISTER_SPEC);
export const registerSnippetCompletion = (kind: DocKind): CompletionSource => snippetCompletion(kind, REGISTER_SPEC);
export const REGISTER_TEMPLATE: Record<DocKind, string> = { markdown: templateFor(REGISTER_SPEC, 'markdown'), asciidoc: templateFor(REGISTER_SPEC, 'asciidoc') };
export const insertRegister = (view: EditorView, kind: DocKind) => insertDiagram(view, kind, REGISTER_SPEC);
export const diagnoseRegisters = (doc: Text, kind: DocKind) => diagnose(doc, kind, REGISTER_SPEC);

// Help for writing a `regmap` block in the editor: colours, completion, a template to insert and a live check. The machinery is in
// diagramEditor.ts, shared with the other diagrams; this file says what a register map is. Its fields and style are a register
// diagram's, so their words come from there.
import { StreamLanguage, type StreamParser } from '@codemirror/language';
import type { CompletionSource } from '@codemirror/autocomplete';
import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { TimelineError as RegmapErrorType } from '../shared/timeline/spec.ts';
import { KEYS, REGISTER_KEYS, REGISTER_VALUES } from '../shared/regmap/vocab.ts';
import { completion, contextAt as contextIn, diagnose, findBlocks, insertDiagram, isInfo, snippetCompletion, templateFor, type DiagramSpec, type DocKind } from './diagramEditor.ts';
import { registerParser } from './registerEditor.ts';

/** The YAML of a register map is coloured like that of a register diagram. */
export const regmapParser: StreamParser<{ quoted: boolean; bare: boolean; waveNext: boolean }> = { ...registerParser, name: 'regmap' };
export const regmapLanguage = StreamLanguage.define(regmapParser);

const BODY = `title: \${1:Registers}
base: \${2:0x4000_0000}
registers:
  - name: \${3:CTRL}
    offset: 0x000
    desc: \${4:Control register.}
    fields:
      - { name: EN, bits: 1, type: RW, access: RW, reset: 0, desc: Enable. }
      - { name: MODE, bits: 3, type: RW, access: RW, reset: 0 }
  - { name: \${5:STATUS}, offset: 0x004, access: RO, reset: 0, desc: Status. }
\${}`;

export const REGMAP_SPEC: DiagramSpec = {
  lang: 'regmap',
  keys: { top: KEYS.top, register: KEYS.register, field: REGISTER_KEYS.field, style: REGISTER_KEYS.style },
  sectionOfKey: { registers: 'register', fields: 'field', style: 'style' },
  values: REGISTER_VALUES,
  dateKeys: new Set(),
  templateBody: BODY,
  snippetDetail: 'table of registers with their fields',
  load: async () => {
    const { parseRegmap } = await import('../shared/regmap/spec.ts');
    const { TimelineError } = await import('../shared/timeline/spec.ts');
    return { parse: parseRegmap, isError: (e): e is RegmapErrorType => e instanceof TimelineError };
  },
};

/** The server draws a fenced block as a register map when the first word of its info string is `regmap`, in any case. */
export const isRegmapInfo = (info: string) => isInfo(info, 'regmap');
export const findRegmapBlocks = (doc: Text, kind: DocKind) => findBlocks(doc, kind, 'regmap');
export const regmapContextAt = (doc: Text, pos: number, kind: DocKind) => contextIn(REGMAP_SPEC, doc, pos, kind);
export const regmapCompletion = (kind: DocKind): CompletionSource => completion(kind, REGMAP_SPEC);
export const regmapSnippetCompletion = (kind: DocKind): CompletionSource => snippetCompletion(kind, REGMAP_SPEC);
export const REGMAP_TEMPLATE: Record<DocKind, string> = { markdown: templateFor(REGMAP_SPEC, 'markdown'), asciidoc: templateFor(REGMAP_SPEC, 'asciidoc') };
export const insertRegmap = (view: EditorView, kind: DocKind) => insertDiagram(view, kind, REGMAP_SPEC);
export const diagnoseRegmaps = (doc: Text, kind: DocKind) => diagnose(doc, kind, REGMAP_SPEC);

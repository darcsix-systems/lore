// Help for writing a `memory` block in the editor: colours, completion, a template to insert and a live check. The machinery is in
// diagramEditor.ts, shared with the other diagrams; this file says what a memory map is.
import { StreamLanguage, type StreamParser } from '@codemirror/language';
import type { CompletionSource } from '@codemirror/autocomplete';
import type { Text } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { TimelineError as MemoryErrorType } from '../shared/timeline/spec.ts';
import { KEYS, VALUES } from '../shared/memory/vocab.ts';
import { completion, contextAt as contextIn, diagnose, findBlocks, insertDiagram, isInfo, snippetCompletion, templateFor, type DiagramSpec, type DocKind } from './diagramEditor.ts';
import { registerParser } from './registerEditor.ts';

/** The YAML of a memory map is coloured like that of a register diagram: keys, numbers, names of colours and strings. */
export const memoryParser: StreamParser<{ quoted: boolean; bare: boolean; waveNext: boolean }> = { ...registerParser, name: 'memory' };
export const memoryLanguage = StreamLanguage.define(memoryParser);

const BODY = `title: \${1:Address map}
regions:
  - { name: \${2:Boot ROM}, base: 0x0000_0000, size: 64K, type: rom, attr: RX }
  - { name: SRAM, base: 0x2000_0000, size: 256K, type: ram, attr: RWX }
  - { name: Peripherals, base: 0x4000_0000, size: 1M, type: io }
\${}`;

export const MEMORY_SPEC: DiagramSpec = {
  lang: 'memory',
  keys: KEYS,
  sectionOfKey: { regions: 'region', style: 'style' },
  values: VALUES,
  dateKeys: new Set(),
  templateBody: BODY,
  snippetDetail: 'regions of an address space',
  load: async () => {
    const { parseMemory } = await import('../shared/memory/spec.ts');
    const { TimelineError } = await import('../shared/timeline/spec.ts');
    return { parse: parseMemory, isError: (e): e is MemoryErrorType => e instanceof TimelineError };
  },
};

/** The server draws a fenced block as a memory map when the first word of its info string is `memory`, in any case. */
export const isMemoryInfo = (info: string) => isInfo(info, 'memory');
export const findMemoryBlocks = (doc: Text, kind: DocKind) => findBlocks(doc, kind, 'memory');
export const memoryContextAt = (doc: Text, pos: number, kind: DocKind) => contextIn(MEMORY_SPEC, doc, pos, kind);
export const memoryCompletion = (kind: DocKind): CompletionSource => completion(kind, MEMORY_SPEC);
export const memorySnippetCompletion = (kind: DocKind): CompletionSource => snippetCompletion(kind, MEMORY_SPEC);
export const MEMORY_TEMPLATE: Record<DocKind, string> = { markdown: templateFor(MEMORY_SPEC, 'markdown'), asciidoc: templateFor(MEMORY_SPEC, 'asciidoc') };
export const insertMemory = (view: EditorView, kind: DocKind) => insertDiagram(view, kind, MEMORY_SPEC);
export const diagnoseMemories = (doc: Text, kind: DocKind) => diagnose(doc, kind, MEMORY_SPEC);

// The kinds of diagram a document can hold: each is a code block whose text is YAML, drawn on the server. Everything that is the
// same for every kind (finding them in a document, numbering them, saving one as a file, telling `lore check`) goes through this
// list, so a new kind is a new entry here and not a new branch in six places.
import { drawBlock as drawTimeline } from './timeline/index.ts';
import { drawTimingBlock } from './timing/index.ts';
import { drawRegisterBlock } from './register/index.ts';
import { drawRegmapBlock } from './regmap/index.ts';
import { drawMemoryBlock } from './memory/index.ts';
import { drawLogicBlock } from './logic/index.ts';
import { logicFileName, standaloneLogic } from './logic/standalone.ts';
import { drawGraphBlock } from './graph/index.ts';
import { graphFileName, standaloneGraph } from './graph/standalone.ts';
import { standaloneMemory, memoryFileName } from './memory/standalone.ts';
import { standaloneTimeline, timelineFileName } from './timeline/standalone.ts';
import { standaloneTiming, timingFileName } from './timing/standalone.ts';
import { standaloneRegister, registerFileName } from './register/standalone.ts';
import type { Element } from 'hast';
import type { TimelineError } from '../../shared/timeline/spec.ts';
import type { RenderContext, TimelineEntry } from './types.ts';

export type DiagramKind = 'timeline' | 'timing' | 'register' | 'regmap' | 'memory' | 'block' | 'state' | 'logic';
export type Scheme = 'auto' | 'light' | 'dark';
export type FileFormat = 'html' | 'svg';
/** What a person can save: the two files the diagram makes, or a picture of it. */
export type ExportFormat = FileFormat | 'png';

export type Block = { ok: true; element: Element; warnings: string[] } | { ok: false; error: TimelineError };

export interface DiagramDef {
  kind: DiagramKind;
  /** The first word of the code block's info string. */
  lang: string;
  noun: string;
  nouns: string;
  /** The heading of the error shown in place of a drawing that has a mistake. */
  errorTitle: string;
  /** Where the render notes each diagram of this kind, in document order. */
  entries(ctx: RenderContext): TimelineEntry[] | undefined;
  setEntries(ctx: RenderContext, list: TimelineEntry[]): void;
  /** CSS class on the element that replaces a block with a mistake in it. */
  failedClass: string;
  draw(source: string, nth: number, entries: TimelineEntry[] | undefined, print: boolean): Block;
  /** Absent for a kind that is not a picture (a register map is a table), which cannot be saved as a file. */
  standalone?(source: string, format: FileFormat, opts: { scheme?: Scheme }): { text: string; contentType: string };
  fileName?(base: string, label: string, format: ExportFormat): string;
  /** The element of the standalone page that is the diagram, for a PNG. */
  selector?: string;
}

export const DIAGRAMS: readonly DiagramDef[] = [
  {
    kind: 'timeline', lang: 'timeline', noun: 'timeline', nouns: 'Timelines', errorTitle: 'Timeline', failedClass: 'timeline-failed',
    entries: ctx => ctx.timelines, setEntries: (ctx, list) => { ctx.timelines = list; },
    draw: (source, nth, entries) => drawTimeline(source, nth, entries),
    standalone: standaloneTimeline, fileName: timelineFileName, selector: '.timeline',
  },
  {
    kind: 'timing', lang: 'timing', noun: 'timing diagram', nouns: 'Timing diagrams', errorTitle: 'Timing diagram', failedClass: 'timing-failed',
    entries: ctx => ctx.timings, setEntries: (ctx, list) => { ctx.timings = list; },
    draw: drawTimingBlock, standalone: standaloneTiming, fileName: timingFileName, selector: '.timing',
  },
  {
    kind: 'register', lang: 'register', noun: 'register diagram', nouns: 'Register diagrams', errorTitle: 'Register diagram', failedClass: 'register-failed',
    entries: ctx => ctx.registers, setEntries: (ctx, list) => { ctx.registers = list; },
    draw: drawRegisterBlock, standalone: standaloneRegister, fileName: registerFileName, selector: '.register',
  },
  {
    kind: 'memory', lang: 'memory', noun: 'memory map', nouns: 'Memory maps', errorTitle: 'Memory map', failedClass: 'memory-failed',
    entries: ctx => ctx.memories, setEntries: (ctx, list) => { ctx.memories = list; },
    draw: drawMemoryBlock, standalone: standaloneMemory, fileName: memoryFileName, selector: '.memory',
  },
  {
    kind: 'logic', lang: 'logic', noun: 'logic diagram', nouns: 'Logic diagrams', errorTitle: 'Logic diagram', failedClass: 'logic-failed',
    entries: ctx => ctx.logics, setEntries: (ctx, list) => { ctx.logics = list; },
    draw: drawLogicBlock, standalone: standaloneLogic, fileName: logicFileName('logic'), selector: '.logic',
  },
  {
    kind: 'block', lang: 'block', noun: 'block diagram', nouns: 'Block diagrams', errorTitle: 'Block diagram', failedClass: 'block-failed',
    entries: ctx => ctx.blocks, setEntries: (ctx, list) => { ctx.blocks = list; },
    draw: drawGraphBlock('block'), standalone: (s, f, o) => standaloneGraph('block', s, f, o), fileName: graphFileName('block'), selector: '.graph',
  },
  {
    kind: 'state', lang: 'state', noun: 'state machine', nouns: 'State machines', errorTitle: 'State machine', failedClass: 'state-failed',
    entries: ctx => ctx.states, setEntries: (ctx, list) => { ctx.states = list; },
    draw: drawGraphBlock('state'), standalone: (s, f, o) => standaloneGraph('state', s, f, o), fileName: graphFileName('state'), selector: '.graph',
  },
  {
    kind: 'regmap', lang: 'regmap', noun: 'register map', nouns: 'Register maps', errorTitle: 'Register map', failedClass: 'regmap-failed',
    entries: ctx => ctx.regmaps, setEntries: (ctx, list) => { ctx.regmaps = list; },
    draw: drawRegmapBlock,
  },
];

export const KIND_NAMES = DIAGRAMS.filter(d => d.standalone).map(d => d.kind);
export const diagramOf = (kind: DiagramKind): DiagramDef => DIAGRAMS.find(d => d.kind === kind)!;
export const diagramForLang = (lang: string): DiagramDef | undefined => DIAGRAMS.find(d => d.lang === lang);

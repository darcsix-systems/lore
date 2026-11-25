/**
 * The words block diagrams and state machines understand, with a line of help for each. They are one kind of picture, boxes joined
 * by arrows, and share a parser; they differ in what the lists are called (`blocks` and `links`, `states` and `transitions`) and in
 * the defaults. The parser checks against these lists and the editor completes from them, so the two cannot disagree. Kept free of
 * the YAML library so the editor can load it at once.
 */
export { PALETTE_NAMES, PALETTE_SIZE, PALETTES, TIMING_PALETTES } from '../timing/vocab.ts';
export type { PaletteName } from '../timing/vocab.ts';
import { PALETTE_NAMES, PALETTES } from '../timing/vocab.ts';

export interface Word { word: string; doc: string }

export type Flavour = 'block' | 'state';

export const DIRECTIONS = ['right', 'down', 'left', 'up'] as const;
export const EDGE_KINDS = ['->', '<->', '-', '..>'] as const;
export const FILLS = ['tint', 'solid', 'none'] as const;

const common = {
  top: [
    { word: 'title', doc: 'Shown above the diagram.' },
    { word: 'id', doc: 'A short name for exporting this diagram. Not only digits.' },
    { word: 'direction', doc: 'Which way the arrows mostly run: right, down, left or up.' },
    { word: 'style', doc: 'Colours and sizes: palette, colors, line-width, font-size, node-gap, rank-gap, and more.' },
  ],
  style: [
    { word: 'palette', doc: 'pastel (default: soft colours for dark pages) or vivid.' },
    { word: 'colors', doc: 'Colours by type: colors: { memory: sky, io: peach }.' },
    { word: 'line-width', doc: 'The thickness of the outlines, 1 to 4. Default 1.4.' },
    { word: 'arrow-width', doc: 'The thickness of the arrows, 1 to 4. Default 1.2.' },
    { word: 'font-size', doc: 'The base text size, 8 to 24. Every text in the diagram is sized from it. Default 12.' },
    { word: 'font', doc: 'A font name or list, such as "Inter, sans-serif". By default the page\'s own font.' },
    { word: 'font-weight', doc: 'The weight of names: 400, 500, 600 or 700 (or normal, bold). Default 500.' },
    { word: 'node-gap', doc: 'The space between boxes side by side, 12 to 120. Default 44.' },
    { word: 'rank-gap', doc: 'The space between one column (or row) of boxes and the next, 24 to 200. Default 72.' },
    { word: 'fill', doc: 'tint (default: a light fill of the box\'s colour), solid or none.' },
  ],
} as const;

const edgeKeys = (what: string) => [
  { word: 'from', doc: `Where the ${what} starts: the id or name of a box.` },
  { word: 'to', doc: `Where it ends: the id or name of a box.` },
  { word: 'label', doc: 'A label beside it.' },
  { word: 'kind', doc: '->  an arrow (default), <->  an arrow at each end, -  a plain line, ..>  a dashed arrow.' },
  { word: 'color', doc: 'A colour for this one: a name (sky, mint, peach, rose, lilac, butter, aqua, stone) or hex like #0a8.' },
] as const;

export const KEYS = {
  block: {
    top: [...common.top, 
      { word: 'blocks', doc: 'The boxes. A list with at least one: a name, or a set of settings (name, id, type, note, contains).' },
      { word: 'links', doc: 'The arrows between boxes: "cpu -> bus: AXI", or a set of settings (from, to, label, kind).' },
    ],
    node: [
      { word: 'name', doc: 'Shown in the box. Required.' },
      { word: 'id', doc: 'A short token for naming this box in links, if the name is awkward to type.' },
      { word: 'type', doc: 'The kind of box (core, memory, io, ...). Everything of one type has one colour, set under style: colors.' },
      { word: 'color', doc: 'Choose one colour for this box: a name (sky, mint, peach, rose, lilac, butter, aqua, stone) or hex like #0a8.' },
      { word: 'note', doc: 'Small text under the name, or a list of lines.' },
      { word: 'contains', doc: 'Makes this box a frame around the boxes listed (by id or name), such as a subsystem.' },
    ],
    edge: edgeKeys('arrow'),
    style: common.style,
  },
  state: {
    top: [...common.top,
      { word: 'states', doc: 'The states. A list with at least one: a name, or a set of settings (name, id, type, note, contains).' },
      { word: 'transitions', doc: 'The arrows between states: "Idle -> Run: start", or a set of settings (from, to, label). [*] (or (*), which needs no quotes) is the start as the source, or the end as the target.' },
    ],
    node: [
      { word: 'name', doc: 'Shown in the state. Required.' },
      { word: 'id', doc: 'A short token for naming this state in transitions, if the name is awkward to type.' },
      { word: 'type', doc: 'The kind of state (normal, error, ...). Everything of one type has one colour, set under style: colors.' },
      { word: 'color', doc: 'Choose one colour for this state: a name (sky, mint, peach, rose, lilac, butter, aqua, stone) or hex like #0a8.' },
      { word: 'note', doc: 'Small text under the name, such as entry actions, or a list of lines.' },
      { word: 'contains', doc: 'Makes this a composite state: a frame around the states listed (by id or name).' },
    ],
    edge: [
      ...edgeKeys('transition'),
      { word: 'in', doc: 'For a transition from or to [*]: the composite state the start or end belongs to.' },
    ],
    style: common.style,
  },
} as const satisfies Record<Flavour, Record<string, readonly Word[]>>;

export type Section = 'top' | 'node' | 'edge' | 'style';
export const keyNames = (flavour: Flavour, section: Section): string[] => KEYS[flavour][section].map(k => k.word);

export const VALUES: Record<string, readonly Word[]> = {
  direction: DIRECTIONS.map(word => ({ word, doc: 'Which way the arrows mostly run.' })),
  kind: EDGE_KINDS.map(word => ({ word, doc: 'The look of the line.' })),
  palette: PALETTES.map(word => ({ word, doc: 'Palette.' })),
  color: PALETTE_NAMES.map(word => ({ word, doc: 'Palette colour.' })),
  fill: FILLS.map(word => ({ word, doc: 'How a box is filled.' })),
  'font-weight': [{ word: '400', doc: 'Regular.' }, { word: '500', doc: 'Medium (default).' }, { word: '600', doc: 'Semibold.' }, { word: '700', doc: 'Bold.' }],
};

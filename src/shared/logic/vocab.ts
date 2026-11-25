/**
 * What a logic diagram is made of, with a line of help for each word. The parser checks against these lists and the editor completes
 * from them, so the two cannot disagree. Kept free of the YAML library so the editor can load it at once.
 */
export { PALETTE_NAMES, PALETTE_SIZE, PALETTES, TIMING_PALETTES } from '../timing/vocab.ts';
export type { PaletteName } from '../timing/vocab.ts';
import { PALETTE_NAMES, PALETTES } from '../timing/vocab.ts';

export interface Word { word: string; doc: string }

export const FILLS = ['tint', 'solid', 'none'] as const;
export const SIDES = ['left', 'right', 'top', 'bottom'] as const;
export type Side = (typeof SIDES)[number];

/** The gates, which take a number of inputs, and the symbols that do not. */
export const GATES = ['and', 'or', 'nand', 'nor', 'xor', 'xnor'] as const;
export const KINDS = [...GATES, 'not', 'buf', 'mux', 'demux', 'dff', 'latch', 'ram', 'rom', 'fifo', 'alu', 'input', 'output', 'port', 'block', 'module'] as const;
export type Kind = (typeof KINDS)[number];

export const KIND_DOCS: Record<Kind, string> = {
  and: 'AND gate. inputs: 2 to 8 (default 2). Pins a, b, c, ... and y.',
  or: 'OR gate. inputs: 2 to 8. Pins a, b, ... and y.',
  nand: 'NAND gate. inputs: 2 to 8. Pins a, b, ... and y.',
  nor: 'NOR gate. inputs: 2 to 8. Pins a, b, ... and y.',
  xor: 'XOR gate. inputs: 2 to 8. Pins a, b, ... and y.',
  xnor: 'XNOR gate. inputs: 2 to 8. Pins a, b, ... and y.',
  not: 'Inverter. Pins a and y.',
  buf: 'Buffer. Pins a and y.',
  mux: 'Multiplexer. inputs: 2 to 8 data inputs (default 2), pins d0, d1, ..., a select s below, and y.',
  demux: 'Demultiplexer. outputs: 2 to 8 (default 2). Pins a, a select s below, and y0, y1, ...',
  dff: 'D flip-flop. Pins d, clk, q. reset: true adds rst, enable: true adds en, qn: true adds qn.',
  latch: 'Latch. Pins d, en and q.',
  ram: 'Memory with read and write. Pins addr, din, we, clk and dout.',
  rom: 'Read-only memory. Pins addr and dout; enable: true adds en.',
  fifo: 'FIFO buffer. Pins din, wr, rd, clk, and dout, full, empty.',
  alu: 'Arithmetic logic unit. Pins a, b, op, and y; flags: true adds zero and carry.',
  input: 'A top-level input of the design. One pin, out.',
  output: 'A top-level output of the design. One pin, in.',
  port: 'An input or output of a module that is not the top level. dir: in (pin out, a source inside) or out (pin in).',
  block: 'A box with any pins and any label. inputs, outputs, top and bottom list the pin names.',
  module: 'A frame around the parts listed in contains, such as a module or a clock domain.',
};

export const KEYS = {
  top: [
    { word: 'title', doc: 'Shown above the diagram.' },
    { word: 'id', doc: 'A short name for exporting this diagram. Not only digits.' },
    { word: 'parts', doc: 'The parts of the circuit. A list with at least one: gates, muxes, registers, memories, an ALU, inputs and outputs, ports, generic blocks, and module frames.' },
    { word: 'wires', doc: 'What joins what: "a -> g1.a", "g1.y -> out: sum", or a set of settings (from, to, label, width, color). A pin may be left out where the part has only one that fits.' },
    { word: 'style', doc: 'Colours and sizes: palette, colors, line-width, wire-width, font-size, scale, node-gap, rank-gap, and more.' },
  ],
  part: [
    { word: 'kind', doc: 'What the part is: and, or, nand, nor, xor, xnor, not, buf, mux, demux, dff, latch, ram, rom, fifo, alu, input, output, port, block or module. Required.' },
    { word: 'name', doc: 'The label: the name of a signal or a module, or what a block does. Shown in or beside the symbol.' },
    { word: 'id', doc: 'A short token for naming this part in wires, if the name is awkward to type. By default the name, made into a token.' },
    { word: 'width', doc: 'The width in bits of the signal this part drives. Wider than 1 draws its wires as a bus with the width marked.' },
    { word: 'inputs', doc: 'For a gate or mux, how many inputs (2 to 8). For a block, the list of input pin names.' },
    { word: 'outputs', doc: 'For a demux, how many outputs (2 to 8). For a block, the list of output pin names.' },
    { word: 'top', doc: 'For a block: pin names along the top.' },
    { word: 'bottom', doc: 'For a block: pin names along the bottom.' },
    { word: 'dir', doc: 'For a port: in or out.' },
    { word: 'reset', doc: 'For a flip-flop: true adds a reset pin, rst.' },
    { word: 'enable', doc: 'For a flip-flop or a ROM: true adds an enable pin, en.' },
    { word: 'qn', doc: 'For a flip-flop: true adds the inverted output, qn.' },
    { word: 'flags', doc: 'For an ALU: true adds the outputs zero and carry.' },
    { word: 'type', doc: 'The kind of part for colour (clock, data, ...). Everything of one type has one colour, set under style: colors.' },
    { word: 'color', doc: 'Choose one colour for this part: a name (sky, mint, peach, rose, lilac, butter, aqua, stone) or hex like #0a8.' },
    { word: 'note', doc: 'Small text under a symbol, or a list of lines.' },
    { word: 'contains', doc: 'For a module: the parts inside it, by id or name.' },
  ],
  wire: [
    { word: 'from', doc: 'Where the wire starts: a part, or part.pin. The pin is an output.' },
    { word: 'to', doc: 'Where it ends: a part, or part.pin, or several separated by commas.' },
    { word: 'label', doc: 'A label on the wire.' },
    { word: 'width', doc: 'The width in bits of this wire, if not that of the part driving it.' },
    { word: 'color', doc: 'A colour for this wire: a name or hex.' },
  ],
  style: [
    { word: 'palette', doc: 'pastel (default: soft colours for dark pages) or vivid.' },
    { word: 'colors', doc: 'Colours by part type: colors: { clock: peach, data: sky }.' },
    { word: 'line-width', doc: 'The thickness of the symbols\' outlines, 1 to 4. Default 1.4.' },
    { word: 'wire-width', doc: 'The thickness of the wires, 1 to 4. Default 1.2. A bus is drawn twice as thick.' },
    { word: 'font-size', doc: 'The base text size, 8 to 24. Every text in the diagram is sized from it. Default 12.' },
    { word: 'font', doc: 'A font name or list, such as "Inter, sans-serif". By default the page\'s own font.' },
    { word: 'font-weight', doc: 'The weight of labels: 400, 500, 600 or 700 (or normal, bold). Default 500.' },
    { word: 'scale', doc: 'The size of the symbols, 0.6 to 2. Default 1.' },
    { word: 'node-gap', doc: 'The space between parts above and below each other, 8 to 120. Default 28.' },
    { word: 'rank-gap', doc: 'The space between one column of parts and the next, where the wires run, 32 to 240. Default 80.' },
    { word: 'fill', doc: 'tint (default: a light fill of the part\'s colour), solid or none.' },
  ],
} as const satisfies Record<string, readonly Word[]>;

export type Section = keyof typeof KEYS;
export const keyNames = (section: Section): string[] => KEYS[section].map(k => k.word);

export const VALUES: Record<string, readonly Word[]> = {
  kind: KINDS.map(word => ({ word, doc: KIND_DOCS[word] })),
  dir: [{ word: 'in', doc: 'An input of the module.' }, { word: 'out', doc: 'An output of the module.' }],
  palette: PALETTES.map(word => ({ word, doc: 'Palette.' })),
  color: PALETTE_NAMES.map(word => ({ word, doc: 'Palette colour.' })),
  fill: FILLS.map(word => ({ word, doc: 'How a symbol is filled.' })),
  'font-weight': [{ word: '400', doc: 'Regular.' }, { word: '500', doc: 'Medium (default).' }, { word: '600', doc: 'Semibold.' }, { word: '700', doc: 'Bold.' }],
};

/**
 * The words a register diagram understands, with a line of help for each. The parser checks against these lists and the
 * editor completes from them, so the two cannot disagree. Kept free of the YAML library so the editor can load it at once.
 */
export { PALETTE_NAMES, PALETTE_SIZE, PALETTES, TIMING_PALETTES } from '../timing/vocab.ts';
export type { PaletteName } from '../timing/vocab.ts';
import { PALETTE_NAMES, PALETTES } from '../timing/vocab.ts';

export interface Word { word: string; doc: string }

export const ORDERS = ['lsb-first', 'msb-first'] as const;
export const DIRECTIONS = ['msb-left', 'lsb-left'] as const;
export const LANE_ORDERS = ['msb-top', 'lsb-top'] as const;
export const NUMBERS = ['edges', 'all', 'none'] as const;
export const FILLS = ['tint', 'solid', 'none'] as const;
export const ROTATES = ['auto', 'never'] as const;

/** The keys of each kind of settings, in the order they are usually written. */
export const KEYS = {
  top: [
    { word: 'title', doc: 'Shown above the register.' },
    { word: 'id', doc: 'A short name for exporting this diagram. Not only digits.' },
    { word: 'header', doc: 'A line of text above the register.' },
    { word: 'footer', doc: 'A line of text below it.' },
    { word: 'bits', doc: 'How many bits wide the register is, such as 32. By default the fields add up to it; any bits the fields do not cover are drawn as reserved.' },
    { word: 'lanes', doc: 'How many rows the register is split into, such as 4 for a 32-bit register drawn as four bytes. By default 1, or one lane per 32 bits.' },
    { word: 'order', doc: 'The order the fields are listed in: lsb-first (default, as WaveDrom has it) or msb-first.' },
    { word: 'direction', doc: 'Which end is drawn on the left: msb-left (default, as in a datasheet) or lsb-left. The top lane holds the most significant bits.' },
    { word: 'lane-order', doc: 'Which lane is on top: msb-top (default, the most significant bits first, as in a datasheet) or lsb-top.' },
    { word: 'numbers', doc: 'Bit numbers above the fields: edges (the first and last bit of each field, default), all, or none.' },
    { word: 'fields', doc: 'The fields of the register. A list with at least one field.' },
    { word: 'style', doc: 'Colours and sizes: palette, colors, line-width, font-size, bit-width, row-height, and more.' },
  ],
  field: [
    { word: 'name', doc: 'Shown inside the field. Leave it out for a reserved field, which is hatched.' },
    { word: 'bits', doc: 'How many bits wide the field is. Required.' },
    { word: 'attr', doc: 'Text below the field, such as RW, or a list of lines: [RW, "reset 0"].' },
    { word: 'value', doc: 'A value for the field, such as 0x1F or 0b0101, drawn as one digit under each bit.' },
    { word: 'reset', doc: 'The value after reset. The same as value: it is drawn under the bits and listed in a register map.' },
    { word: 'access', doc: 'How software can use the field: RW, RO, WO, W1C... It is the first note under the field and a column in a register map.' },
    { word: 'desc', doc: 'What the field is for. Listed in a register map; not drawn in the diagram.' },
    { word: 'type', doc: 'The kind of field (control, status, ...). Everything of one type has one colour, set under style: colors.' },
    { word: 'color', doc: 'Choose one colour for this field: a name (sky, mint, peach, rose, lilac, butter, aqua, stone) or hex like #0a8.' },
    { word: 'reserved', doc: 'true to hatch a field that has a name, such as RES.' },
    { word: 'rotate', doc: 'auto (default: a name that does not fit across a narrow field is turned sideways) or never.' },
  ],
  style: [
    { word: 'palette', doc: 'pastel (default: soft colours for dark pages) or vivid.' },
    { word: 'colors', doc: 'Colours by field type: colors: { control: mint, status: "#a8d5e5" }.' },
    { word: 'line-width', doc: 'The thickness of the outlines, 1 to 4. Default 1.4.' },
    { word: 'font-size', doc: 'The base text size, 8 to 24. Every text in the diagram is sized from it. Default 12.' },
    { word: 'font', doc: 'A font name or list, such as "Inter, sans-serif". By default the page\'s own font.' },
    { word: 'font-weight', doc: 'The weight of field names: 400, 500, 600 or 700 (or normal, bold). Default 500.' },
    { word: 'bit-width', doc: 'The width of one bit, 14 to 80. Default 26. The diagram still scales to the page.' },
    { word: 'row-height', doc: 'The height of a field, 28 to 120, the same for every lane. By default 46, and a lane grows by itself when a name needs to be turned sideways.' },
    { word: 'lane-gap', doc: 'The space between lanes, 8 to 80. Default 22.' },
    { word: 'bit-ticks', doc: 'true (default) draws a small mark at each bit boundary inside a field; false leaves them out.' },
    { word: 'fill', doc: 'tint (default: a light fill of the field\'s colour), solid or none.' },
  ],
} as const satisfies Record<string, readonly Word[]>;

export type Section = keyof typeof KEYS;
export const keyNames = (section: Section): string[] => KEYS[section].map(k => k.word);

/** Values worth suggesting, by key. */
export const VALUES: Record<string, readonly Word[]> = {
  order: ORDERS.map(word => ({ word, doc: 'The order fields are listed in.' })),
  direction: DIRECTIONS.map(word => ({ word, doc: 'Which end is on the left.' })),
  'lane-order': LANE_ORDERS.map(word => ({ word, doc: 'Which lane is on top.' })),
  numbers: NUMBERS.map(word => ({ word, doc: 'Which bit numbers are shown.' })),
  palette: PALETTES.map(word => ({ word, doc: 'Palette.' })),
  color: PALETTE_NAMES.map(word => ({ word, doc: 'Palette colour.' })),
  fill: FILLS.map(word => ({ word, doc: 'How a field is filled.' })),
  rotate: ROTATES.map(word => ({ word, doc: 'Whether a name may be turned sideways.' })),
  reserved: [{ word: 'true', doc: 'Hatch this field.' }],
  'bit-ticks': [{ word: 'true', doc: 'Marks at each bit.' }, { word: 'false', doc: 'No marks.' }],
  'font-weight': [{ word: '400', doc: 'Regular.' }, { word: '500', doc: 'Medium (default).' }, { word: '600', doc: 'Semibold.' }, { word: '700', doc: 'Bold.' }],
};

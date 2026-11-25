/**
 * The words a register map understands, with a line of help for each. Read by the parser and by the editor's completion, so the
 * two cannot disagree. Kept free of the YAML library so the editor can load it at once. A field has the keys of a register
 * diagram's field (see register/vocab.ts), and the `style` is a register diagram's.
 */
export { KEYS as REGISTER_KEYS, VALUES as REGISTER_VALUES } from '../register/vocab.ts';
export interface Word { word: string; doc: string }

export const KEYS = {
  top: [
    { word: 'title', doc: 'A heading above the map.' },
    { word: 'width', doc: 'How many bits wide a register is, 1 to 512. Default 32. A register can say its own.' },
    { word: 'base', doc: 'The address the offsets are counted from, such as 0x4000_0000. With it the table shows addresses; without it, offsets.' },
    { word: 'registers', doc: 'The registers, in the order they are listed. A list with at least one register.' },
    { word: 'diagrams', doc: 'true (default) draws each register that has fields as a diagram with a table of its fields; false gives only the summary table.' },
    { word: 'numbers', doc: 'Bit numbers above the fields of the diagrams: edges (default), all, or none.' },
    { word: 'style', doc: 'The look of the diagrams: palette, colors, bit-width, row-height, and so on, as for a register diagram.' },
  ],
  register: [
    { word: 'name', doc: 'The name of the register, such as MAC_CTRL. Required, and not used twice.' },
    { word: 'offset', doc: 'Where the register is, such as 0x010. A number, or text like "0x1000_0010". Required.' },
    { word: 'width', doc: 'This register\'s width in bits, if not the width of the map.' },
    { word: 'access', doc: 'How software can use the register as a whole: RW, RO... By default taken from the fields, when they all agree.' },
    { word: 'reset', doc: 'The value after reset. By default worked out from the fields, when every field has a reset.' },
    { word: 'desc', doc: 'What the register is for.' },
    { word: 'fields', doc: 'The fields, lowest bit first, as in a register diagram. Without them the register is only a row of the table.' },
  ],
} as const satisfies Record<string, readonly Word[]>;

export type Section = keyof typeof KEYS;
export const keyNames = (section: Section): string[] => KEYS[section].map(k => k.word);

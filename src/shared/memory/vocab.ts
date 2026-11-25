/**
 * The words a memory map understands, with a line of help for each. The parser checks against these lists and the editor completes
 * from them, so the two cannot disagree. Kept free of the YAML library so the editor can load it at once.
 */
export { PALETTE_NAMES, PALETTE_SIZE, PALETTES, TIMING_PALETTES } from '../timing/vocab.ts';
export type { PaletteName } from '../timing/vocab.ts';
import { PALETTE_NAMES, PALETTES } from '../timing/vocab.ts';

export interface Word { word: string; doc: string }

export const ORDERS = ['high-top', 'low-top'] as const;
export const SCALES = ['equal', 'log', 'linear'] as const;
export const FILLS = ['tint', 'solid', 'none'] as const;

export const KEYS = {
  top: [
    { word: 'title', doc: 'Shown above the map.' },
    { word: 'id', doc: 'A short name for exporting this diagram. Not only digits.' },
    { word: 'width', doc: 'How many bits an address has, such as 32 (default) or 64. It sets how many hex digits an address is written with.' },
    { word: 'regions', doc: 'The regions of the address space. A list with at least one region. They are drawn in address order, whatever order you list them in.' },
    { word: 'order', doc: 'high-top (default: the highest address at the top, as in most processor manuals) or low-top.' },
    { word: 'scale', doc: 'How tall a region is: equal (default, all the same), log (taller for a bigger region, on a log scale), or linear (in proportion to size, within limits).' },
    { word: 'gaps', doc: 'true (default) draws the unmapped space between regions as a hatched strip; false leaves it out.' },
    { word: 'style', doc: 'Colours and sizes: palette, colors, line-width, font-size, box-width, row-height, and more.' },
  ],
  region: [
    { word: 'name', doc: 'Shown inside the region. Required.' },
    { word: 'base', doc: 'The first address, such as 0x2000_0000. A number, or text if it is larger than 9007199254740991. Required.' },
    { word: 'size', doc: 'How big the region is: a number of bytes, or 64K, 1M, 2G (powers of 1024), or hex like 0x10000. Give the size or the end.' },
    { word: 'end', doc: 'The last address of the region, instead of a size.' },
    { word: 'type', doc: 'The kind of region (ram, rom, io, ...). Everything of one type has one colour, set under style: colors.' },
    { word: 'color', doc: 'Choose one colour for this region: a name (sky, mint, peach, rose, lilac, butter, aqua, stone) or hex like #0a8.' },
    { word: 'attr', doc: 'Small text under the name, such as RWX, or a list of lines.' },
  ],
  style: [
    { word: 'palette', doc: 'pastel (default: soft colours for dark pages) or vivid.' },
    { word: 'colors', doc: 'Colours by region type: colors: { ram: sky, rom: stone }.' },
    { word: 'line-width', doc: 'The thickness of the outlines, 1 to 4. Default 1.4.' },
    { word: 'font-size', doc: 'The base text size, 8 to 24. Every text in the diagram is sized from it. Default 12.' },
    { word: 'font', doc: 'A font name or list, such as "Inter, sans-serif". By default the page\'s own font.' },
    { word: 'font-weight', doc: 'The weight of region names: 400, 500, 600 or 700 (or normal, bold). Default 500.' },
    { word: 'box-width', doc: 'The width of the column of regions, 120 to 600. Default 260. The diagram still scales to the page.' },
    { word: 'row-height', doc: 'The height of a region, 24 to 120. With scale: log or linear it is the height of the smallest. Default 40.' },
    { word: 'fill', doc: 'tint (default: a light fill of the region\'s colour), solid or none.' },
  ],
} as const satisfies Record<string, readonly Word[]>;

export type Section = keyof typeof KEYS;
export const keyNames = (section: Section): string[] => KEYS[section].map(k => k.word);

export const VALUES: Record<string, readonly Word[]> = {
  order: ORDERS.map(word => ({ word, doc: 'Which end is on top.' })),
  scale: SCALES.map(word => ({ word, doc: 'How a region\'s height follows its size.' })),
  gaps: [{ word: 'true', doc: 'Draw unmapped space.' }, { word: 'false', doc: 'Leave it out.' }],
  palette: PALETTES.map(word => ({ word, doc: 'Palette.' })),
  color: PALETTE_NAMES.map(word => ({ word, doc: 'Palette colour.' })),
  fill: FILLS.map(word => ({ word, doc: 'How a region is filled.' })),
  'font-weight': [{ word: '400', doc: 'Regular.' }, { word: '500', doc: 'Medium (default).' }, { word: '600', doc: 'Semibold.' }, { word: '700', doc: 'Bold.' }],
};

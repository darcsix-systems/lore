/**
 * The words a timing diagram understands, with a line of help for each. The parser checks against these lists and the
 * editor completes from them, so the two cannot disagree. Kept free of the YAML library so the editor can load it at once.
 */

export interface Word { word: string; doc: string }

export const PALETTE_NAMES = ['sky', 'mint', 'peach', 'rose', 'lilac', 'butter', 'aqua', 'stone'] as const;
export const PALETTE_SIZE = PALETTE_NAMES.length;

export const PALETTES = ['pastel', 'vivid'] as const;
export type PaletteName = (typeof PALETTES)[number];

/**
 * [on a dark page, on a light page or paper], plain sRGB hex so every renderer agrees, including those that read an SVG file
 * outside a browser. Pastel is soft and bright for dark pages, and deepens on light ones so the lines stay readable.
 */
export const TIMING_PALETTES: Record<PaletteName, ReadonlyArray<readonly [string, string]>> = {
  pastel: [
    ['#8fc7f2', '#2f78b5'],   // sky
    ['#8fddb8', '#1f8a5b'],   // mint
    ['#f5b78e', '#c0661f'],   // peach
    ['#f29db3', '#c4405f'],   // rose
    ['#b9a6f0', '#6c4fd1'],   // lilac
    ['#eddc8b', '#9a7b00'],   // butter
    ['#84dcdc', '#1a8a8a'],   // aqua
    ['#b4bfcc', '#5d6878'],   // stone
  ],
  vivid: [
    ['#3aa0ff', '#1565c0'],
    ['#35d07f', '#12804a'],
    ['#ff9a3c', '#c25b00'],
    ['#ff5c7a', '#c0153f'],
    ['#a07cff', '#5b32c8'],
    ['#ffd23c', '#8a6d00'],
    ['#2fd3d3', '#0a8080'],
    ['#94a3b8', '#475569'],
  ],
};

export const GRIDS = ['none', 'ticks', 'full'] as const;
export const BUS_FILLS = ['tint', 'none', 'solid'] as const;
export const BUS_ENDS = ['angled', 'square'] as const;
export const CLOCKS = ['rising', 'falling'] as const;
export const PLACES = ['inline', 'bottom'] as const;
export const ARROW_KINDS = ['->', '~>', '<->', '-'] as const;
export type ArrowKind = (typeof ARROW_KINDS)[number];

/** The characters of a wave, each one tick. */
export const WAVE_TOKENS: Word[] = [
  { word: '0', doc: 'Low.' },
  { word: '1', doc: 'High.' },
  { word: 'x', doc: 'Unknown or don\'t care, hatched.' },
  { word: 'z', doc: 'High impedance: a line in the middle.' },
  { word: 'z[text]', doc: 'High impedance with a label written on the line, such as z[released].' },
  { word: '[text]', doc: 'A bus value with a label, such as [ADDR]. Starts a new value.' },
  { word: '=', doc: 'A bus value taking its label from the next entry of the signal\'s data list.' },
  { word: 'p', doc: 'A clock pulse: high for the first half of the tick, then low.' },
  { word: 'n', doc: 'An inverted clock pulse: low, then high.' },
  { word: '.', doc: 'The same as the tick before. A bus value carries on, a clock repeats.' },
  { word: '|', doc: 'A break in time: the level carries on, drawn with a break mark.' },
];

/** The keys of each kind of settings, in the order they are usually written. */
export const KEYS = {
  top: [
    { word: 'title', doc: 'Shown above the diagram.' },
    { word: 'id', doc: 'A short name for exporting this diagram. Not only digits.' },
    { word: 'header', doc: 'A line of text above the signals.' },
    { word: 'footer', doc: 'A line of text below the signals.' },
    { word: 'ticks', doc: 'How many ticks wide. By default the longest wave.' },
    { word: 'numbers', doc: 'true to number the ticks above the signals. The first is 0, or set first.' },
    { word: 'first', doc: 'The number of the first tick when numbers is on. Default 0.' },
    { word: 'grid', doc: 'none, ticks (marks at the top and bottom) or full (a faint line through every tick).' },
    { word: 'signals', doc: 'The waves, top to bottom. A list with at least one signal. A group is a list item with group: and signals:.' },
    { word: 'regions', doc: 'Shaded spans of time across every signal, each with a bracket and a label below: "1..3: SETUP", or { from, to, text, color }.' },
    { word: 'marks', doc: 'Dots on a signal at a point in time, such as "clk@1.5", for sampling edges and the like.' },
    { word: 'legend', doc: 'Notes at the bottom, each with a dot or a coloured swatch: { mark: true, text: "sampling edge" }.' },
    { word: 'arrows', doc: 'Arrows and measures between points, such as "PSEL@1 -> PENABLE@2: setup".' },
    { word: 'style', doc: 'Colours and sizes: palette, colors, line-width, slope, row-height, tick-width, bus-fill, bus-ends.' },
  ],
  signal: [
    { word: 'name', doc: 'Shown at the left of the wave.' },
    { word: 'id', doc: 'A short token for referring to this signal in arrows, if the name is awkward to type.' },
    { word: 'wave', doc: 'One entry per tick, separated by spaces: 0 1 x z [label] = p n . |' },
    { word: 'clock', doc: 'rising or falling: a clock that fills the diagram. Instead of wave.' },
    { word: 'data', doc: 'Labels for the "=" entries of the wave, in order.' },
    { word: 'phase', doc: 'Shifts the wave later by this many ticks, such as 0.5.' },
    { word: 'type', doc: 'The kind of signal (control, data, ...). Everything of one type has one colour, set under style: colors.' },
    { word: 'color', doc: 'Choose one colour for this signal: a name (sky, mint, peach, rose, lilac, butter, aqua, stone) or hex like #0a8.' },
  ],
  group: [
    { word: 'group', doc: 'A name shown at the left, spanning its signals.' },
    { word: 'signals', doc: 'The signals of the group.' },
  ],
  arrow: [
    { word: 'from', doc: 'Where it starts: a signal and a tick, like PSEL@1 (the middle of a tick is 1.5).' },
    { word: 'to', doc: 'Where it ends: a signal and a tick, like PENABLE@2.' },
    { word: 'kind', doc: '->  an arrow, ~>  a curved arrow, <->  a measure with a head at each end, -  a plain line. Default ->.' },
    { word: 'text', doc: 'A label drawn on it, such as tSU.' },
    { word: 'place', doc: 'bottom puts a <-> measure below the signals, with dotted lines down from its ends. Default inline.' },
  ],
  region: [
    { word: 'from', doc: 'Where the span begins, in ticks.' },
    { word: 'to', doc: 'Where it ends, in ticks.' },
    { word: 'text', doc: 'A label below, under a bracket.' },
    { word: 'color', doc: 'A palette name or hex. By default the next colour in turn.' },
  ],
  mark: [
    { word: 'at', doc: 'A signal and a tick, like clk@1.5.' },
    { word: 'color', doc: 'A palette name or hex. Default peach.' },
  ],
  legend: [
    { word: 'text', doc: 'The note, shown beside its dot or swatch.' },
    { word: 'mark', doc: 'true, or a colour: shows a dot like the marks.' },
    { word: 'region', doc: 'A colour: shows a swatch like the regions.' },
  ],
  style: [
    { word: 'palette', doc: 'pastel (default: soft colours for dark pages) or vivid.' },
    { word: 'colors', doc: 'Colours by signal type: colors: { control: mint, data: "#a8d5e5" }.' },
    { word: 'line-width', doc: 'The thickness of the waves, 1 to 4. Default 1.6.' },
    { word: 'arrow-width', doc: 'The thickness of arrows and measures, 0.5 to 4. Default 1.2.' },
    { word: 'grid-width', doc: 'The thickness of the grid, tick marks and group brackets, 0.5 to 3. Default 1.' },
    { word: 'font-size', doc: 'The base text size, 8 to 24. Every text in the diagram is sized from it (the title is 1.3 times, small labels 0.9). Default 12.' },
    { word: 'font', doc: 'A font name or list, such as "Inter, sans-serif". By default the page\'s own font.' },
    { word: 'font-weight', doc: 'The weight of signal names and bus labels: 400, 500, 600 or 700 (or normal, bold). Default 500.' },
    { word: 'slope', doc: 'How long an edge takes, as a part of a tick: 0 (vertical) to 0.5. Default 0.12.' },
    { word: 'row-height', doc: 'The height of one signal, 24 to 80. Default 34.' },
    { word: 'tick-width', doc: 'The width of one tick, 16 to 120. Default 44. The diagram still scales to the page.' },
    { word: 'bus-fill', doc: 'tint (default: a light fill of the signal\'s colour), solid or none.' },
    { word: 'bus-ends', doc: 'angled (default) or square.' },
  ],
} as const satisfies Record<string, readonly Word[]>;

export type Section = keyof typeof KEYS;
export const keyNames = (section: Section): string[] => KEYS[section].map(k => k.word);

/** Values worth suggesting, by key. */
export const VALUES: Record<string, readonly Word[]> = {
  clock: CLOCKS.map(word => ({ word, doc: 'Clock edge.' })),
  grid: GRIDS.map(word => ({ word, doc: 'Grid style.' })),
  palette: PALETTES.map(word => ({ word, doc: 'Palette.' })),
  color: PALETTE_NAMES.map(word => ({ word, doc: 'Palette colour.' })),
  'bus-fill': BUS_FILLS.map(word => ({ word, doc: 'How a bus value is filled.' })),
  'font-weight': [{ word: '400', doc: 'Regular.' }, { word: '500', doc: 'Medium (default).' }, { word: '600', doc: 'Semibold.' }, { word: '700', doc: 'Bold.' }],
  'bus-ends': BUS_ENDS.map(word => ({ word, doc: 'The shape of a bus value\'s ends.' })),
  place: PLACES.map(word => ({ word, doc: 'Where a measure is drawn.' })),
  kind: ARROW_KINDS.map(word => ({ word, doc: 'Arrow kind.' })),
  numbers: [{ word: 'true', doc: 'Number the ticks.' }],
  wave: WAVE_TOKENS,
};

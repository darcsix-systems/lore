/**
 * The words a timeline understands, with a line of help for each. The parser checks against these lists, and the
 * editor completes from them, so the two cannot disagree. Kept free of the YAML library so the editor can load it at once.
 */

export interface Word { word: string; doc: string }

export const SYMBOLS = ['diamond', 'circle', 'triangle', 'flag', 'star'] as const;
export type MilestoneSymbol = (typeof SYMBOLS)[number];
export const PALETTE_SIZE = 8;
/**
 * [fill, text on the fill], as plain sRGB hex so that every renderer agrees, including the ones that read an SVG
 * file outside a browser. They were chosen in OKLCH (L 0.52 to 0.76) and converted. Mid-tones, to stay legible on a dark or a light page.
 */
export const TIMELINE_PALETTE: ReadonlyArray<readonly [string, string]> = [
  ['#5862e1', '#fff'],      // indigo   oklch(0.56 0.19 275)
  ['#009494', '#fff'],      // teal     oklch(0.60 0.11 195)
  ['#e5a323', '#2e1a01'],   // amber    oklch(0.76 0.15 78), dark text
  ['#d63053', '#fff'],      // rose     oklch(0.58 0.20 15)
  ['#2e9e52', '#fff'],      // green    oklch(0.62 0.15 150)
  ['#9548cc', '#fff'],      // violet   oklch(0.56 0.20 308)
  ['#0091ce', '#fff'],      // sky      oklch(0.62 0.14 235)
  ['#5e6a7a', '#fff'],      // slate    oklch(0.52 0.03 255)
];
export const PALETTE_NAMES = ['indigo', 'teal', 'amber', 'rose', 'green', 'violet', 'sky', 'slate'] as const;

export const FORMATS = ['short', 'long', 'numeric'] as const;
export const GRIDLINES = ['none', 'tick', 'full'] as const;
export const WEEK_STARTS = ['monday', 'sunday'] as const;

/** The keys of each kind of settings, in the order they are usually written. */
export const KEYS = {
  top: [
    { word: 'title', doc: 'Shown above the chart.' },
    { word: 'id', doc: 'A short name for exporting this timeline. Not only digits.' },
    { word: 'types', doc: 'Colours for kinds of task: types: { hardware: teal, software: [indigo, "#9548cc"] }. One colour gives shades of it; two give a ramp between them.' },
    { word: 'range', doc: 'The dates the axis covers, like 2026-01 .. 2027-06. By default it fits the content.' },
    { word: 'start', doc: 'Where the axis begins, like 2026-03. Work that began earlier is cut off at this edge and marked with an arrow, so a nearly finished task takes little room. The end fits the content.' },
    { word: 'today', doc: 'true, or a date: draws a dashed line.' },
    { word: 'axis', doc: 'How the time axis looks: unit, labels, format, gridlines, week-start.' },
    { word: 'rows', doc: 'The bars. A list with at least one row.' },
  ],
  row: [
    { word: 'label', doc: 'Shown at the left of the bar.' },
    { word: 'type', doc: 'The kind of task. Its phases are shades of the type\'s colour. A phase can set its own type.' },
    { word: 'start', doc: 'Where the first phase begins. Later phases begin where the one before ends.' },
    { word: 'phases', doc: 'The stages of the bar, in order.' },
    { word: 'milestones', doc: 'Symbols placed on the bar.' },
  ],
  phase: [
    { word: 'name', doc: 'Shown on the bar, and can be long and descriptive. The same name has the same colour in every row of its type.' },
    { word: 'id', doc: 'A short token for this phase, such as dev. A milestone can sit at its end with after: dev. Unique within the row.' },
    { word: 'start', doc: 'Optional. Defaults to the end of the previous phase. Set it to leave a gap.' },
    { word: 'end', doc: 'When the phase ends. A month, quarter or year means the end of it.' },
    { word: 'duration', doc: 'Instead of end: 10d, 6w, 4m or 2y.' },
    { word: 'margin', doc: 'How uncertain the end is: 2w, or -1w/+3w for early/late. Drawn as a hatched zone.' },
    { word: 'type', doc: 'The kind of task, which decides the colour family. Overrides the type of the row.' },
    { word: 'color', doc: 'Choose one colour for this phase: a name (indigo, teal, amber, rose, green, violet, sky, slate), a number 0 to 7, or hex like #0a8.' },
  ],
  milestone: [
    { word: 'name', doc: 'Shown above the bar.' },
    { word: 'date', doc: 'When it happens: 2026-03-14, 2026-03, 2026-Q2 or 2026.' },
    { word: 'after', doc: 'Instead of date: the id (or name) of a phase in this row. The milestone sits at the end of that phase, so a change to the phase moves it.' },
    { word: 'margin', doc: 'How uncertain the date is: 2w, or -1w/+3w for early/late. Drawn as an error bar.' },
    { word: 'symbol', doc: 'diamond (default), circle, triangle, flag or star.' },
    { word: 'color', doc: 'A palette colour, 0 to 7. Milestones are white by default.' },
  ],
  axis: [
    { word: 'unit', doc: 'The finest division, and the spacing of the grid: day, week, month, quarter, year or auto.' },
    { word: 'labels', doc: 'Up to three rows of labels, in any order: [month, quarter, year].' },
    { word: 'format', doc: 'short (Q2, Jan, W12), long (Q2 2026, January, Week 12) or numeric.' },
    { word: 'gridlines', doc: 'none, tick (small ticks under the axis) or full.' },
    { word: 'week-start', doc: 'monday or sunday.' },
  ],
  range: [
    { word: 'start', doc: 'First date of the axis.' },
    { word: 'end', doc: 'Last date of the axis. A month or year means the end of it.' },
  ],
} as const satisfies Record<string, readonly Word[]>;

export type Section = keyof typeof KEYS;
export const keyNames = (section: Section): string[] => KEYS[section].map(k => k.word);

const UNIT_DOCS: Word[] = [
  { word: 'day', doc: 'One division per day.' },
  { word: 'week', doc: 'One per ISO week.' },
  { word: 'month', doc: 'One per calendar month.' },
  { word: 'quarter', doc: 'Q1 to Q4.' },
  { word: 'year', doc: 'One per year.' },
];

/** Values worth suggesting, by key. Dates and margins are suggested by the editor, from today's date. */
export const VALUES: Record<string, readonly Word[]> = {
  symbol: SYMBOLS.map(word => ({ word, doc: 'Milestone symbol.' })),
  unit: [{ word: 'auto', doc: 'Choose from the range.' }, ...UNIT_DOCS],
  labels: UNIT_DOCS,
  format: FORMATS.map(word => ({ word, doc: 'Label style.' })),
  gridlines: GRIDLINES.map(word => ({ word, doc: 'Grid style.' })),
  'week-start': WEEK_STARTS.map(word => ({ word, doc: 'First day of the week.' })),
  color: PALETTE_NAMES.map((name, i) => ({ word: String(i), doc: name })),
  margin: [
    { word: '1w', doc: 'Up to a week either way.' },
    { word: '2w', doc: 'Up to two weeks either way.' },
    { word: '1m', doc: 'Up to a month either way.' },
    { word: '±3d', doc: 'Up to three days either way.' },
    { word: '-1w/+3w', doc: 'Up to a week early, three weeks late.' },
  ],
  duration: [
    { word: '2w', doc: 'Two weeks.' },
    { word: '3m', doc: 'Three calendar months.' },
    { word: '6m', doc: 'Six calendar months.' },
    { word: '1y', doc: 'One year.' },
  ],
  today: [{ word: 'true', doc: 'Today, from the clock.' }],
};

/** Keys whose value is a date. */
export const DATE_KEYS = new Set(['start', 'end', 'date', 'today']);

# Timing diagrams

A timing diagram shows signals over time: clocks, single bits, buses with values, and the arrows and measures that explain how one signal causes or constrains another. It is what a datasheet or a hardware specification uses to describe an interface.

You write it as YAML in a code block. Lore draws it as an SVG with a transparent background, in the viewer, in the editor preview and in PDFs. You can also save one as a standalone HTML page or SVG file, and convert a [WaveDrom](https://wavedrom.com) diagram into one.

For a tour of what it can draw, see the [timing examples](timing-examples.md). The [example specification](examples/ethernet-mac-spec.md) uses eight of them in context.

## Writing one

In Markdown, use a `timing` code block. In AsciiDoc, use `[source,timing]`.

````markdown
```timing
title: APB write
numbers: true
signals:
  - { name: pclk, clock: rising }
  - { name: psel, type: control, wave: "0 1 1 1 0 0" }
  - { name: penable, type: control, wave: "0 0 1 1 0 0" }
  - { name: paddr, type: data, wave: "x [0x40] . . x x" }
arrows:
  - "psel@1 -> penable@2: setup"
```
````

```asciidoc
[source,timing]
----
title: APB write
signals:
  - { name: pclk, clock: rising }
  ...
----
```

In the editor, the **Timing** button inserts a complete example with its fields ready to fill in, and typing `timin` at the start of a line offers the same. Keys and values are suggested as you type, with a line of help for each, and a mistake is underlined where it is.

## Waves

A wave has one entry for each tick, separated by spaces. Tick 0 starts at the left edge.

| Entry | Meaning |
|---|---|
| `0` `1` | Low and high. |
| `x` | Unknown, or don't care. Hatched. |
| `z` | High impedance. A dotted line in the middle. `z[released]` writes a label on the line. |
| `[text]` | A bus value with a label, such as `[ADDR]`. It starts a new value. A label may hold spaces and brackets one level deep, as in `[D0[3:0]]`. |
| `=` | A bus value whose label comes from the next entry of the signal's `data` list. |
| `p` `n` | A clock pulse: high for the first half of the tick, then low (`p`), or the reverse (`n`). |
| `.` | The same as the tick before. A bus value carries on; a clock repeats. |
| `\|` | A break in time. The level carries on, with a break mark. |

A wave shorter than the diagram holds its last value to the right edge. A wave that starts with `[` must be in quotes, because YAML reads `[` as a list: write `wave: "[A] . ."`, or put another entry first, as in `x [A] .`.

`clock: rising` (or `falling`) fills the diagram with a clock and is the same as `p . . .` (or `n . . .`). A diagram made only of clocks needs `ticks`, since no wave says how wide it is.

### Signals

| Key | Meaning |
|---|---|
| `name` | Shown at the left. Required. |
| `wave` | The entries, as above. |
| `clock` | `rising` or `falling`, instead of `wave`. |
| `data` | Labels for the `=` entries, in order. |
| `phase` | Shifts the wave later by this many ticks, such as `0.5`. Before it starts, the wave holds its first value. This is how data that changes half a tick after the clock is drawn. |
| `type` | The kind of signal. Everything of one type has one colour. |
| `color` | One colour for this signal, which beats its type. |
| `id` | A short token for naming the signal in arrows, if the name is awkward to type. |

A list item with `group:` and `signals:` makes a group: a bracket and a name at the left, spanning its signals.

## The whole diagram

| Key | Meaning |
|---|---|
| `title`, `header`, `footer` | Text above the diagram, above the signals, and below. |
| `id` | A short name for exporting this diagram. It cannot be only digits. |
| `ticks` | How wide it is. By default the longest wave. At most 200. |
| `numbers` | `true` to number the ticks, starting from `first` (default 0). |
| `grid` | `none`, `ticks` (marks at the top and bottom) or `full` (a faint line through every tick). |
| `signals` | At least one, at most 60. |
| `arrows`, `regions`, `marks`, `legend` | The annotations below. |
| `style` | Colours and sizes (below). |

Unknown keys are an error, so a typo is caught instead of ignored.

## Annotations

Positions are in ticks, counting from the left edge: `1` is the start of the second tick and `1.5` is the middle of it.

### Arrows and measures

```yaml
arrows:
  - "psel@1 -> penable@2: setup"          # a signal, a tick, a kind, another signal, a tick, a label
  - { from: pclk@1, to: pclk@2, kind: "<->", text: tCK, place: bottom }
```

| Kind | Draws |
|---|---|
| `->` | An arrow, with a dot at its start. The default. |
| `~>` | A curved arrow. |
| `<->` | A measure with a head at each end. The label is written on the line, which stops either side of it. |
| `-` | A plain line. |

A signal is named by its `name`, or by its `id` if it has one. If two signals have the same name, give them ids. With `place: bottom`, a `<->` measure is drawn under the signals with dotted lines down from the two points, which is how a setup or hold time is usually shown. Measures that do not touch share a line.

### Regions

A shaded span of time across every signal, with a bracket and a label below it.

```yaml
regions:
  - "1..2: SETUP"
  - { from: 2, to: 3, text: ACCESS, color: sky }
```

By default each region takes the next colour in turn.

### Marks and the legend

A mark is a dot on a signal at a point in time, such as the clock edge where a transfer happens. The legend explains them.

```yaml
marks: [pclk@4, pclk@5]
legend:
  - { mark: true, text: "transfer completes" }
  - { region: mint, text: "good frame" }
```

## Colour and style

Signals are coloured by `type`. The first type to appear takes the first colour of the palette, the next takes the second, and so on. Choose colours under `style: colors`. A signal with no type is drawn in the page's text colour, and a clock in a muted one.

```yaml
style:
  palette: pastel                # or vivid
  colors: { control: mint, data: "#a8d5e5" }
  line-width: 2
```

The default is a soft pastel palette that is easy on a dark page. On a light page, and in PDFs, the same colours are used in deeper values so the lines stay readable. A colour is a **name** (`sky`, `mint`, `peach`, `rose`, `lilac`, `butter`, `aqua`, `stone`), a **number** 0 to 7 in that order, or **hex** such as `#0a8`. A hex colour is used as written in every theme.

| Key | Meaning | Default |
|---|---|---|
| `palette` | `pastel` or `vivid`. | `pastel` |
| `colors` | Colours by signal type. | |
| `line-width` | Thickness of the waves, 1 to 4. | 1.6 |
| `arrow-width` | Thickness of arrows and measures, 0.5 to 4. | 1.2 |
| `grid-width` | Thickness of the grid, tick marks and group brackets, 0.5 to 3. | 1 |
| `font-size` | The base text size, 8 to 24. Every other text size is a multiple of it, so the diagram stays balanced. | 12 |
| `font` | A font name or list, such as `"Inter, sans-serif"`. | the page's font |
| `font-weight` | Of signal names and bus labels: 400, 500, 600 or 700. | 500 |
| `slope` | How long an edge takes, as a part of a tick, 0 to 0.5. | 0.12 |
| `row-height` | The height of one signal, 24 to 80. | 34 |
| `tick-width` | The width of one tick, 16 to 120. The diagram still scales to the page, and is never wider than its natural size. | 44 |
| `bus-fill` | `tint`, `solid` or `none`. | `tint` |
| `bus-ends` | `angled` or `square`. | `angled` |

The background is always transparent. In the app, text and grid lines follow your theme. In a PDF, a diagram is drawn in the official style: its colours are kept, but `line-width`, `arrow-width`, `grid-width`, `font-size`, `font` and `font-weight` are ignored, because PDF styling is never overridden by a document.

## Saving a diagram as a file

In the app, hover a diagram and use the strip above it: **HTML**, **SVG** or **PNG**, and which colour scheme the file is for. If the file changed after the page was drawn, the app refuses and asks you to reload. From the command line:

```sh
lore export spec.md --list-timings                 # number, id and title of each
lore export spec.md --timing 3 --format svg        # by number, counting from 1
lore export spec.md --timing apb-write -o apb.html # by id
lore export spec.md --timing 3 --scheme dark
```

The rules are the same as for [timelines](timelines.md#saving-a-timeline-as-a-file). The files need nothing else: no script, no network, no web fonts. An SVG has its colours written out with no CSS variables, so vector editors and converters can open it, and it stays within its natural size.

**PNG.** `--format png` (or a name ending `.png`) saves a picture: transparent, at twice the size (`--scale 1` to `4`), made by the same engine that prints PDFs, so the engine must be installed (`lore doctor` says). With no scheme chosen the colours are the light ones; pass `--scheme dark` for a picture to put on a dark page. An SVG is sharper wherever it is accepted; a PNG is for slides, chat and wikis that do not take SVG.

## Importing a WaveDrom diagram

```sh
lore import-wavedrom diagram.json > block.md       # a ```timing block
lore import-wavedrom diagram.json --as asciidoc
lore import-wavedrom - --as yaml < diagram.json
```

It reads WaveDrom's JSON, or the looser JavaScript notation WaveDrom accepts (single quotes, no quotes on keys, trailing commas). It prints the block and does not write any file. What it could not carry across is listed on standard error.

Carried across: signals, groups, clocks (`p P n N`), levels (`0 1 x z h H l L`), buses with `data`, holds and breaks, `phase`, `hscale`, the heading and foot text, tick numbers, and `node` letters with `edge` arrows. Not carried across: register and logic diagrams, skins, `period`, the colours of bus values `2` to `9`, and the exact shapes of edges with a bar.

A WaveDrom `phase` shifts a wave earlier, while here it can only delay one, so the part of the first tick before the start is cut off, and the converter says so. Review the result before you use it.

## Mistakes

A mistake in a timing diagram is shown above its source in the document, saying what is wrong and where. `lore check` reports it as an error, with the line in Markdown. A diagram with a mistake cannot be saved as a file.

## Limits

A source is at most 64 KB, with at most 60 signals, 200 ticks, 20 groups, 80 arrows, 30 regions, 120 marks and 12 legend items. YAML anchors and aliases are not allowed.

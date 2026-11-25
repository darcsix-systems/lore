# Register diagrams

A register diagram shows the fields of a register: how many bits each takes, what it is called, how software may access it, and what it holds. It is what a datasheet or a hardware specification uses to describe a control or status register.

You write it as YAML in a code block. Lore draws it as an SVG with a transparent background, in the viewer, in the editor preview and in PDFs, in the same soft pastel palette as [timing diagrams](timing.md). You can also save one as a standalone HTML page or SVG file, and convert a [WaveDrom](https://wavedrom.com) register diagram (the bitfield format) into one.

For a tour of what it can draw, see the [register examples](register-examples.md). The [example specification](examples/ethernet-mac-spec.md) draws two registers in context, next to their tables.

## Writing one

In Markdown, use a `register` code block. In AsciiDoc, use `[source,register]`.

````markdown
```register
title: MAC_CTRL
bits: 16
fields:
  - { name: EN, bits: 1, type: control, attr: [RW, "0"] }
  - { name: MODE, bits: 3, type: control, attr: RW, value: 0b101 }
  - { bits: 4 }
  - { name: DIV, bits: 8, type: data, attr: [RW, "0x10"] }
```
````

```asciidoc
[source,register]
----
title: MAC_CTRL
fields:
  - { name: EN, bits: 1 }
  ...
----
```

In the editor, the **Register** button inserts a complete example with its fields ready to fill in, and typing `regis` at the start of a line offers the same. Keys and values are suggested as you type, with a line of help for each, and a mistake is underlined where it is.

## Fields

Fields are listed **from the lowest bit up**, as WaveDrom lists them: the first field is bit 0. A field with no `name` is reserved and is hatched. Bits at the top that no field covers are drawn as reserved too, so you only list what has a name.

| Key | Meaning |
|---|---|
| `name` | Shown inside the field. Optional. |
| `bits` | How many bits wide it is, 1 to 512. Required. |
| `attr` | A line of text below the field, such as `RW`, or a list of lines: `[RW, "reset 0"]`. At most 12 lines. |
| `value` | A value such as `5`, `0x1F` or `0b0101`, drawn as one digit under each bit. A value larger than 9007199254740991 must be written as text. It must fit in the field. |
| `reset` | The same as `value`, under the name a register map uses. Give one of the two. |
| `access` | RW, RO, W1C and so on: the first line under the field, as if it were the first line of `attr`. |
| `desc` | What the field is for. Not drawn here; a [register map](regmap.md) lists it. |
| `type` | The kind of field. Everything of one type has one colour. |
| `color` | One colour for this field, which beats its type. |
| `reserved` | `true` to hatch a field that has a name, such as `RES`. |
| `rotate` | `auto` (default) turns a name sideways when it does not fit across a narrow field and fits along it. `never` keeps it horizontal and shortens it. |

A name that fits neither way is shortened with `…`, and hovering the field shows the whole name, with its bit range.

## The whole register

| Key | Meaning |
|---|---|
| `title`, `header`, `footer` | Text above the register, above the fields, and below. |
| `id` | A short name for exporting this diagram. It cannot be only digits. |
| `bits` | How wide the register is. By default the fields add up to it. |
| `lanes` | How many rows the register is split into, such as `4` for 32 bits as four bytes. By default one lane holds at most 32 bits. The width must divide evenly by it. A field that crosses a lane is drawn in each, and named once. |
| `order` | `lsb-first` (default) or `msb-first`: the order the fields are **listed** in. |
| `direction` | `msb-left` (default, as in a datasheet) or `lsb-left`: which end is **drawn** on the left. The top lane holds the most significant bits. |
| `lane-order` | `msb-top` (default, the most significant bits on top, as in a datasheet) or `lsb-top`. |
| `numbers` | Bit numbers above the fields: `edges` (the first and last bit of each field, default), `all` or `none`. |
| `fields` | At least one, at most 128. |
| `style` | Colours and sizes (below). |

Unknown keys are an error, so a typo is caught instead of ignored.

## Colour and style

Fields are coloured by `type`, exactly as signals are in a timing diagram: the first type to appear takes the first colour of the palette, and `style: colors` chooses them. A field with no type is drawn in the page's text colour, and a reserved field in a muted one.

```yaml
style:
  colors: { RW: sky, RO: stone, W1S: peach }
  bit-width: 36
  row-height: 56
```

The default is a soft pastel palette for dark pages, deepened on light pages and in PDFs. A colour is a **name** (`sky`, `mint`, `peach`, `rose`, `lilac`, `butter`, `aqua`, `stone`), a **number** 0 to 7, or **hex** such as `#0a8`.

| Key | Meaning | Default |
|---|---|---|
| `palette` | `pastel` or `vivid`. | `pastel` |
| `colors` | Colours by field type. | |
| `line-width` | Thickness of the outlines, 1 to 4. | 1.4 |
| `font-size` | The base text size, 8 to 24. Every other text size is a multiple of it. | 12 |
| `font` | A font name or list, such as `"Inter, sans-serif"`. | the page's font |
| `font-weight` | Of field names: 400, 500, 600 or 700. | 500 |
| `bit-width` | The width of one bit, 14 to 80. The diagram still scales to the page, and is never wider than its natural size. | 26 |
| `row-height` | The height of a field, 28 to 120, the same for every lane. Left out, a lane is 46 and grows by itself where a name has to turn sideways. | 46 |
| `lane-gap` | The space between lanes, 8 to 80. | 22 |
| `bit-ticks` | A small mark at each bit boundary inside a field. | `true` |
| `fill` | `tint`, `solid` or `none`. | `tint` |

The background is always transparent. In a PDF, the diagram is drawn in the official style: its colours are kept, but `line-width`, `font-size`, `font` and `font-weight` are ignored.

## Saving a diagram as a file

In the app, hover a register and use the strip above it: **HTML**, **SVG** or **PNG**, and which colour scheme the file is for. From the command line:

```sh
lore export spec.md --list-registers                 # number, id and title of each
lore export spec.md --register 2 --format svg        # by number, counting from 1
lore export spec.md --register mac-ctrl -o mac.html  # by id
```

The rules are the same as for [timelines](timelines.md#saving-a-timeline-as-a-file) and [timing diagrams](timing.md#saving-a-diagram-as-a-file): no script, no network, no web fonts, a transparent background, and an SVG with its colours written out so that vector editors and converters can open it.

**PNG.** `--format png` (or a name ending `.png`) saves a picture: transparent, at twice the size (`--scale 1` to `4`), made by the same engine that prints PDFs, so the engine must be installed (`lore doctor` says). With no scheme chosen the colours are the light ones; pass `--scheme dark` for a picture to put on a dark page. An SVG is sharper wherever it is accepted; a PNG is for slides, chat and wikis that do not take SVG.

## Importing a WaveDrom register diagram

```sh
lore import-bitfield regs.json > block.md            # a ```register block
lore import-bitfield regs.json --as asciidoc
lore import-bitfield - --as yaml < regs.json
```

It reads the list of fields that WaveDrom's bitfield tool takes, or the `{ "reg": [...], "config": {...} }` object of WaveJSON, in JSON or the looser JavaScript notation WaveDrom accepts. It prints the block and does not write any file. What it could not carry across is listed on standard error.

Carried across: `name`, `bits`, `attr` (text, a list, and a number as the field's `value`), `type` (a number becomes a palette colour, a word a `type`), `rotate: 0`, and `config` `bits`, `lanes`, `hflip`, `fontsize`, `fontfamily`, `fontweight`, `hspace`, `vflip` (as `lane-order: lsb-top`), `vspace` (as `row-height`) and `compact` (as a small `lane-gap`). Not carried across: `label`, `legend` and similar options, and other angles of `rotate`. Review the result before you use it.

## Mistakes

A mistake in a register diagram is shown above its source in the document, saying what is wrong and where. `lore check` reports it as an error, with the line in Markdown. A diagram with a mistake cannot be saved as a file.

## Limits

A source is at most 64 KB, with at most 128 fields, 512 bits and 32 lanes. YAML anchors and aliases are not allowed.

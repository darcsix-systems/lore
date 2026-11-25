# Memory maps

A memory map shows an address space as a column of regions: where each starts and ends, how big it is, and what it is. It is the picture a processor manual or a system specification uses for ROM, RAM and the peripheral windows.

You write it as YAML in a code block. Lore draws it as an SVG with a transparent background, in the viewer, in the editor preview and in PDFs, in the same soft pastel palette as [timing diagrams](timing.md) and [register diagrams](register.md). You can also save one as a standalone HTML page or SVG file.

## Writing one

In Markdown, use a `memory` code block. In AsciiDoc, use `[source,memory]`.

````markdown
```memory
title: SoC address map
style: { colors: { ram: sky, rom: stone, io: peach } }
regions:
  - { name: Boot ROM, base: 0x0000_0000, size: 64K, type: rom, attr: RX }
  - { name: SRAM, base: 0x2000_0000, size: 256K, type: ram, attr: RWX }
  - name: Peripherals
    base: 0x4000_0000
    size: 1M
    type: io
    attr: [RW, device memory]
  - { name: DDR, base: 0x8000_0000, size: 1G, type: ram }
```
````

```memory
title: SoC address map
style: { colors: { ram: sky, rom: stone, io: peach } }
regions:
  - { name: Boot ROM, base: 0x0000_0000, size: 64K, type: rom, attr: RX }
  - { name: SRAM, base: 0x2000_0000, size: 256K, type: ram, attr: RWX }
  - name: Peripherals
    base: 0x4000_0000
    size: 1M
    type: io
    attr: [RW, device memory]
  - { name: DDR, base: 0x8000_0000, size: 1G, type: ram }
```

Regions are drawn in address order, whatever order you list them in. The space between two regions is drawn as a hatched strip marked **unmapped**.

In the editor, the **Memory** button inserts an example, and typing `memor` at the start of a line offers it. Mistakes are marked as you type, and `lore check` reports them.

## Regions

| Key | Meaning |
|---|---|
| `name` | Shown inside the region. Required. |
| `base` | The first address. A number such as `0x2000`, or text like `"0x2000_0000"` (YAML does not allow underscores in a number). Required. |
| `size` | A number of bytes, or `64K`, `1M`, `2G`, `1.5M` (powers of 1024, so `1K` is 1024 bytes), or hex like `0x10000`. |
| `end` | The last address, instead of a size. Give one of the two. |
| `type` | The kind of region. Everything of one type has one colour, set under `style.colors`. |
| `color` | One colour for this region, which beats its type: a name (`sky`, `mint`, `peach`, `rose`, `lilac`, `butter`, `aqua`, `stone`) or hex like `#0a8`. |
| `attr` | Small text under the name, such as `RWX`, or a list of lines (at most 4). The region grows to hold them. |

Addresses are exact, up to 128 bits. A number larger than 9007199254740991 must be written as text.

## The whole map

| Key | Meaning |
|---|---|
| `title` | Shown above the map. |
| `id` | A short name for [exporting](#saving-a-diagram-as-a-file) this diagram. It cannot be only digits. |
| `width` | How many bits an address has, 8 to 128. Default 32. A region cannot run past the top of it. |
| `order` | `high-top` (default, the highest address on top, as in most processor manuals) or `low-top`. |
| `scale` | How tall a region is: `equal` (default), `log` (a bigger region is taller, on a log scale) or `linear` (in proportion to its size, within limits). |
| `gaps` | `true` (default) draws the unmapped space between regions; `false` leaves it out. |
| `style` | Colours and sizes, below. |

## Colour and style

`style` takes `palette` (`pastel` or `vivid`), `colors` (a colour for each `type`), `line-width`, `font-size`, `font`, `font-weight` and `fill` (`tint`, `solid` or `none`), which mean what they do in a [register diagram](register.md#colour-and-style), and two for the layout:

| Key | Meaning | Default |
|---|---|---|
| `box-width` | The width of the column of regions, 120 to 600. | 260 |
| `row-height` | The height of a region, 24 to 120. With `scale: log` or `linear` it is the height of the smallest. | 40 |

A PDF has one official style: it keeps colours and layout, and ignores line width, text size, font and weight.

## Saving a diagram as a file

Hover a memory map in the viewer to save it as standalone HTML, SVG or PNG, as for any diagram. From the command line:

```
lore export spec.md --list-memories
lore export spec.md --memory soc -o soc.svg
lore export spec.md --memory soc -o soc.png --scheme dark --scale 3
```

A PNG is a transparent picture, made by the same engine that prints PDFs (the engine must be installed: `lore doctor` says). With no scheme chosen the colours are the light ones. An SVG is sharper wherever it is accepted.

## Mistakes

A map with a mistake shows the message above its source, and the editor marks the line. These are errors: a region with no `base`, or with both or neither of `size` and `end`; a size that is not a size; two regions that overlap; a region that runs past the top of the address space. `lore check` also warns about a name that is cut short because the column is too narrow.

A map has at most 100 regions and a source of at most 64 KB. YAML anchors and aliases are not allowed.

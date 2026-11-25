# Block diagrams and state machines

A block diagram shows the parts of a system as boxes and how they are joined. A state machine shows the states of something and the transitions between them. Both are the same kind of picture, boxes joined by arrows, and Lore draws both from YAML in a code block: you say what is there and what joins what, and Lore lays it out.

They are drawn as an SVG with a transparent background, in the viewer, in the editor preview and in PDFs, in the same soft pastel palette as [timing diagrams](timing.md). You can save one as a standalone HTML page, SVG or PNG file.

[Mermaid](https://mermaid.js.org) diagrams still work in a `mermaid` block, and are the better choice when you want its other diagram types or a look you have already settled on. These blocks are for diagrams that should match the rest of Lore's: the same colours, the same palette on light and dark pages, and a PDF in the official style.

## A block diagram

In Markdown, use a `block` code block. In AsciiDoc, use `[source,block]`.

````markdown
```block
title: SoC
direction: right
style: { colors: { core: sky, mem: mint, io: peach } }
blocks:
  - { name: CPU, type: core, note: Cortex-M33 }
  - { name: Bus, id: bus }
  - { name: Flash, type: mem, note: 1 MB }
  - { name: SRAM, type: mem, note: 256 KB }
  - { name: UART, type: io }
  - { name: SPI, type: io }
  - { name: Peripherals, contains: [UART, SPI] }
links:
  - CPU <-> Bus: AXI
  - Bus -> Flash: read
  - Bus <-> SRAM
  - Bus -> UART: APB
  - Bus -> SPI: APB
```
````

```block
title: SoC
direction: right
style: { colors: { core: sky, mem: mint, io: peach } }
blocks:
  - { name: CPU, type: core, note: Cortex-M33 }
  - { name: Bus, id: bus }
  - { name: Flash, type: mem, note: 1 MB }
  - { name: SRAM, type: mem, note: 256 KB }
  - { name: UART, type: io }
  - { name: SPI, type: io }
  - { name: Peripherals, contains: [UART, SPI] }
links:
  - CPU <-> Bus: AXI
  - Bus -> Flash: read
  - Bus <-> SRAM
  - Bus -> UART: APB
  - Bus -> SPI: APB
```

A block is a name, or a set of settings. The arrows are lines of text: `from -> to: label`, where the two ends are the id or the name of a block. Put a space on each side of the arrow, so that a name can hold a hyphen: `Boot ROM - CPU`. You do not need quotes, even though the label follows a colon.

| Arrow | Draws |
|---|---|
| `A -> B` | an arrow |
| `A <-> B` | an arrow at each end |
| `A - B` | a plain line |
| `A ..> B` | a dashed arrow |

An arrow can also be a set of settings, for a colour or a kind that is hard to write as text: `{ from: A, to: B, label: irq, kind: "..>", color: rose }`.

## A state machine

Use a `state` code block (`[source,state]` in AsciiDoc). The lists are `states` and `transitions`.

````markdown
```state
title: Link controller
style: { colors: { ok: mint, bad: rose } }
states:
  - Idle
  - { name: Connecting, note: "entry / start_timer" }
  - { name: Connected, type: ok }
  - { name: Failed, type: bad }
transitions:
  - (*) -> Idle
  - Idle -> Connecting: connect
  - Connecting -> Connected: ack
  - Connecting -> Failed: timeout
  - Connecting -> Connecting: retry [n < 3]
  - Connected -> Idle: disconnect
  - Failed -> Idle: reset
  - Connected -> (*): shutdown
```
````

```state
title: Link controller
style: { colors: { ok: mint, bad: rose } }
states:
  - Idle
  - { name: Connecting, note: "entry / start_timer" }
  - { name: Connected, type: ok }
  - { name: Failed, type: bad }
transitions:
  - (*) -> Idle
  - Idle -> Connecting: connect
  - Connecting -> Connected: ack
  - Connecting -> Failed: timeout
  - Connecting -> Connecting: retry [n < 3]
  - Connected -> Idle: disconnect
  - Failed -> Idle: reset
  - Connected -> (*): shutdown
```

`(*)` (or `[*]`, which must be in quotes) is the start when it is where a transition begins, and the end when it is where one ends. Each use is a mark of its own, so a machine may have several ends. A transition from a state to itself is drawn as a loop. State machines run down the page by default; block diagrams run to the right.

## Frames

A block or state with `contains` is a frame round the others: a subsystem in a block diagram, a composite state in a state machine. Frames can hold frames. A box belongs to one frame at most, and an arrow joins boxes, not frames: connect to something inside. In a state machine, a start or end mark can be placed inside a composite state with a transition written as settings: `{ from: "[*]", to: A, in: On }`.

## Boxes

| Key | Meaning |
|---|---|
| `name` | Shown in the box. Required. |
| `id` | A short token for naming the box in arrows. By default it is the name, made lower case, with other characters as hyphens. |
| `type` | The kind of box. Everything of one type has one colour, set under `style.colors`; types without a colour take the next free one in the palette. |
| `color` | One colour for this box, which beats its type: a name (`sky`, `mint`, `peach`, `rose`, `lilac`, `butter`, `aqua`, `stone`) or hex like `#0a8`. |
| `note` | Small text under the name, or a list of lines (at most 6). |
| `contains` | The boxes inside this one, by id or name. |

## The whole diagram

| Key | Meaning |
|---|---|
| `title` | Shown above the diagram. |
| `id` | A short name for saving this diagram as a file. It cannot be only digits. |
| `direction` | Which way the arrows mostly run: `right`, `down`, `left` or `up`. |
| `blocks` or `states` | The boxes. At least one. |
| `links` or `transitions` | The arrows. |
| `style` | Colours and sizes, below. |

## Colour and style

`style` takes `palette` (`pastel` or `vivid`), `colors`, `line-width`, `arrow-width`, `font-size`, `font`, `font-weight` and `fill` (`tint`, `solid` or `none`), which mean what they do in a [register diagram](register.md#colour-and-style) and a [timing diagram](timing.md), and two for the layout:

| Key | Meaning | Default |
|---|---|---|
| `node-gap` | The space between boxes side by side, 12 to 120. | 44 |
| `rank-gap` | The space between one column (or row) of boxes and the next, 24 to 200. | 72 |

The background is always transparent. A PDF has one official style: it keeps colours and layout, and ignores line width, arrow width, text size, font and weight.

## Saving a diagram as a file

Hover a diagram in the viewer to save it as HTML, SVG or PNG, or from the command line:

```
lore export spec.md --list-blocks
lore export spec.md --block soc -o soc.svg
lore export spec.md --state fsm -o fsm.png --scheme dark
```

The rules are those of [timing diagrams](timing.md#saving-a-diagram-as-a-file).

## In the editor

The **Block** and **State** buttons insert an example, and typing `block` or `state` at the start of a line offers it. Names are completed, mistakes are marked as you type, and the **Diagram preview** panel draws the diagram the cursor is in.

## Mistakes

A diagram with a mistake shows the message above its source, and `lore check` reports it with its line. These are errors: an arrow that is not written as `from -> to`, a name that matches no box or two boxes (give each an id), an id used twice, a box inside itself or inside two frames, and an arrow to a frame. `lore check` warns about a box that no arrow joins.

A diagram has at most 80 boxes and 200 arrows, and a source of at most 64 KB. YAML anchors and aliases are not allowed.

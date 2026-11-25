# Logic diagrams

A logic diagram draws a digital circuit: gates, multiplexers, registers, memories, an ALU, the inputs and outputs of the design, and generic blocks, with the wires between them. You write the parts and what joins what; Lore draws the symbols, places them in columns with the signals running from left to right, and routes the wires in right angles from pin to pin.

They are drawn as an SVG with a transparent background, in the viewer, in the editor preview and in PDFs, in the same soft pastel palette as [timing diagrams](timing.md), and can be saved as HTML, SVG or PNG. They are made for small and medium schematics: a datapath, a handful of gates, a block with its registers and memories. See [What to expect](#what-to-expect).

## Writing one

In Markdown, use a `logic` code block. In AsciiDoc, use `[source,logic]`.

````markdown
```logic
title: Select and register
style: { colors: { clk: peach, data: sky } }
parts:
  - { kind: input, name: a, width: 8, type: data }
  - { kind: input, name: b, width: 8, type: data }
  - { kind: input, name: sel }
  - { kind: input, name: clk, type: clk }
  - { kind: mux, name: m, width: 8 }
  - { kind: dff, name: acc, width: 8 }
  - { kind: output, name: q, width: 8 }
wires:
  - a -> m.d0
  - b -> m.d1
  - sel -> m.s
  - m -> acc.d
  - clk -> acc.clk
  - acc -> q
```
````

```logic
title: Select and register
style: { colors: { clk: peach, data: sky } }
parts:
  - { kind: input, name: a, width: 8, type: data }
  - { kind: input, name: b, width: 8, type: data }
  - { kind: input, name: sel }
  - { kind: input, name: clk, type: clk }
  - { kind: mux, name: m, width: 8 }
  - { kind: dff, name: acc, width: 8 }
  - { kind: output, name: q, width: 8 }
wires:
  - a -> m.d0
  - b -> m.d1
  - sel -> m.s
  - m -> acc.d
  - clk -> acc.clk
  - acc -> q
```

The **Logic** button in the editor inserts an example, and typing `logic` at the start of a line offers it. Names are completed, mistakes are marked as you type, and the **Diagram preview** panel draws the diagram the cursor is in.

## Parts

Every part has a `kind`. Most take a `name`, which is the label (a signal for an input, what a block does) and also how wires refer to it.

| Kind | Draws | Pins |
|---|---|---|
| `and` `or` `nand` `nor` `xor` `xnor` | the gate, with a bubble where it inverts | `inputs: 2` to `8` (default 2): `a`, `b`, `c`, ...; output `y` |
| `not` `buf` | an inverter, a buffer | `a`; `y` |
| `mux` | a multiplexer | `inputs: 2` to `8` data inputs `d0`, `d1`, ...; select `s` below; `y` |
| `demux` | a demultiplexer | `a`; select `s` below; `outputs: 2` to `8`: `y0`, `y1`, ... |
| `dff` | a D flip-flop | `d`, `clk`, `q`; `reset: true` adds `rst`, `enable: true` adds `en`, `qn: true` adds `qn` |
| `latch` | a latch | `d`, `en`; `q` |
| `ram` | a memory | `addr`, `din`, `we`, `clk`; `dout` |
| `rom` | a read-only memory | `addr`; `dout`; `enable: true` adds `en` |
| `fifo` | a FIFO buffer | `din`, `wr`, `rd`, `clk`; `dout`, `full`, `empty` |
| `alu` | an arithmetic logic unit | `a`, `b`, `op` below; `y`; `flags: true` adds `zero` and `carry` |
| `input` | a top-level input of the design | one output pin, `out` |
| `output` | a top-level output of the design | one input pin, `in` |
| `port` | an input or output of a module that is not the top level | `dir: in` (default): pin `out`, a source inside the module; `dir: out`: pin `in` |
| `block` | a box with any label and any pins | `inputs`, `outputs`, `top` and `bottom`: lists of pin names |
| `module` | a dashed frame round other parts | none: `contains` lists the parts inside |

Other settings of a part:

| Key | Meaning |
|---|---|
| `name` | The label. |
| `id` | A short token for naming the part in wires. By default the name made into a token, or the kind with a number when there is no name. |
| `width` | The width in bits of the signal the part drives. More than 1 draws its wires as a bus: twice as thick, with a slash and the width. |
| `type`, `color` | Colour: everything of one `type` has one colour, set under `style.colors`; `color` chooses one for this part. |
| `note` | Small text under a symbol, or a list of lines (at most 4). |

## Wires

A wire is a line of text, `from -> to`, with a space on each side of the arrow. Each end is a part, or `part.pin`. A label follows a colon, and a wire may go to several places, separated by commas.

```yaml
wires:
  - a -> g1.a                 # output of a (it has one) to pin a of g1
  - g1 -> out: sum            # a label
  - clk -> r1.clk, r2.clk     # one signal, two places
  - alu.zero -> z             # an output pin that is not the first, named
```

You can leave the pin out where it is clear. The source of a wire may omit its pin when the part has one output. A target may omit it when the part has a free input: the wires then fill the pins in order, and for a **gate** (whose inputs are interchangeable) Lore chooses the order that keeps the wires from crossing. A pin takes one wire. Write a wire as settings to give it its own `width` or `color`: `{ from: a, to: g1, width: 4, color: rose }`.

A status flag (`zero`, `carry`, `full`, `empty`) is one bit wide whatever the width of the part. A wire from an output of a part to an input of an earlier one is drawn as feedback, round the top.

## Modules

A `module` is a frame round the parts in its `contains` list, such as a block of the design, a clock domain or a hierarchy level. Frames can hold frames. A part is in at most one frame, and a wire joins parts, not frames. Use `port` parts for the inputs and outputs of a module that is not the top level, and `input` and `output` for the design's own.

## Style

`style` takes `palette` (`pastel` or `vivid`), `colors` (a colour for each `type`), `line-width` (the symbols), `wire-width` (the wires; a bus is twice as thick), `font-size`, `font`, `font-weight` and `fill` (`tint`, `solid` or `none`), which mean what they do in a [register diagram](register.md#colour-and-style), and three for the layout:

| Key | Meaning | Default |
|---|---|---|
| `scale` | The size of the symbols, 0.6 to 2. | 1 |
| `node-gap` | The space between parts above and below each other, 8 to 120. | 28 |
| `rank-gap` | The least space between columns, where the wires run, 32 to 240. It grows by itself when many wires have to fit. | 80 |

The background is always transparent. A PDF has one official style: it keeps colours and layout, and ignores line widths, text size, font and weight.

## Saving a diagram as a file

Hover a diagram in the viewer to save it as HTML, SVG or PNG, or from the command line:

```
lore export spec.md --list-logics
lore export spec.md --logic sel -o sel.svg
```

The rules are those of [timing diagrams](timing.md#saving-a-diagram-as-a-file).

## Importing a WaveDrom logic diagram

`lore import-wavedrom` also reads WaveDrom's logic diagrams, the `assign` kind, and prints a `logic` block:

```
lore import-wavedrom gates.json           # a ```logic block on standard output
lore import-wavedrom gates.json --as yaml
```

Each name that is only read becomes an `input`, each name that is assigned becomes an `output`, and each operator becomes a gate: `&` `|` `^` `~&` `~|` `~^` `~` and `=`, and WaveDrom's gate names (`AND`, `OR`, `XOR`, `NAND`, `NOR`, `XNOR`, `NOT`, `INV`, `BUF`) in any case. A name that one assignment gives and another reads is the wire between them. The command says on standard error what it could not carry across: a gate of more than eight terms is built from several, an ellipsis (`"..."`) is left out, and an operator with no gate (arithmetic, say) is drawn as a generic block named for the operator. WaveDrom's own layout is not kept: Lore lays the result out.

## What to expect

The layout is automatic and tuned for readability of small and medium circuits, up to a few dozen parts.

- Signals run left to right. Inputs stand in a column at the left, each level with what it feeds, outputs in a column at the right, each level with what drives it, and everything else as far left as its inputs allow.
- Wires are routed in right angles. Wires that run side by side in the gaps between columns each get a track, so they do not lie on top of each other; in a dense diagram they may still cross, and a wire that skips several columns may pass close to a part.
- Parts inside a `module` are kept together, which can move inputs and outputs away from the edges.
- There is no manual placement. To tidy a diagram, split it: give each part of the design its own diagram, or turn a part into a `block`.

## Mistakes

A diagram with a mistake shows the message above its source, and `lore check` reports it with its line. These are errors: a wire that is not written `from -> to`; a name that matches no part or two (give each an id); a pin that does not exist, naming the pins it has; a pin driven by two wires; a source with several outputs and no pin named; more wires waiting for an input than there are free inputs; a setting that does not belong to the kind (`inputs` on a flip-flop); and a module that contains itself or holds a part another module holds. `lore check` warns about inputs that nothing drives.

A diagram has at most 80 parts and 240 wires, and a source of at most 64 KB. YAML anchors and aliases are not allowed.

# Register maps

A register map is the table a hardware specification uses to list the registers of a block: where each one is, what it is called, what it holds after reset, and how software may use it. Where a register has fields, the map also draws it as a [register diagram](register.md) and lists its fields underneath.

You write it as YAML in a code block. A map is made of ordinary tables, so it is selectable, searchable and prints in a PDF. It cannot be saved as a separate file as a diagram can; copy the tables, or save the diagrams in it by writing them as [register diagrams](register.md).

## Writing one

In Markdown, use a `regmap` code block. In AsciiDoc, use `[source,regmap]`.

````markdown
```regmap
title: MAC registers
base: 0x4000_0000
style: { colors: { RW: sky, W1S: peach } }
registers:
  - name: MAC_CTRL
    offset: 0x010
    desc: Main control.
    fields:
      - { name: TX_EN, bits: 1, type: RW, access: RW, reset: 0, desc: Enable the transmitter. }
      - { name: RX_EN, bits: 1, type: RW, access: RW, reset: 0, desc: Enable the receiver. }
      - { name: SPEED, bits: 2, type: RW, access: RW, reset: 0b10, desc: "0 = 10M, 1 = 100M, 2 = 1G." }
      - { bits: 27 }
      - { name: SOFT_RESET, bits: 1, type: W1S, access: W1S, reset: 0, desc: Self-clearing reset. }
  - { name: MAC_STATUS, offset: 0x014, access: RO, reset: 0x1, desc: Link status. }
  - { name: MAC_ADDR_L, offset: 0x020, reset: 0, desc: "Station address, low 32 bits." }
```
````

That draws a table with one row per register, then, for `MAC_CTRL` (the only register with fields), its name and address, a diagram, and a table of its fields from the top bit down.

```regmap
title: MAC registers
base: 0x4000_0000
style: { colors: { RW: sky, W1S: peach } }
registers:
  - name: MAC_CTRL
    offset: 0x010
    desc: Main control.
    fields:
      - { name: TX_EN, bits: 1, type: RW, access: RW, reset: 0, desc: Enable the transmitter. }
      - { name: RX_EN, bits: 1, type: RW, access: RW, reset: 0, desc: Enable the receiver. }
      - { name: SPEED, bits: 2, type: RW, access: RW, reset: 0b10, desc: "0 = 10M, 1 = 100M, 2 = 1G." }
      - { bits: 27 }
      - { name: SOFT_RESET, bits: 1, type: W1S, access: W1S, reset: 0, desc: Self-clearing reset. }
  - { name: MAC_STATUS, offset: 0x014, access: RO, reset: 0x1, desc: Link status. }
  - { name: MAC_ADDR_L, offset: 0x020, reset: 0, desc: "Station address, low 32 bits." }
```

In the editor, the **Reg map** button inserts an example, and typing `regma` at the start of a line offers it. Mistakes are marked as you type, and `lore check` reports them.

## The whole map

| Key | Meaning |
|---|---|
| `title` | A heading above the map. |
| `width` | The width of a register in bits. Default 32. |
| `base` | The address the offsets count from. With it the first column is **Address**; without, **Offset**. |
| `registers` | The registers, in the order you list them. |
| `diagrams` | `true` (default) draws each register that has fields; `false` gives only the summary table. |
| `numbers` | Bit numbers in the diagrams: `edges` (default), `all` or `none`. |
| `style` | The look of the diagrams, as for a [register diagram](register.md#colour-and-style): `palette`, `colors`, `bit-width`, `row-height`, and so on. |

## A register

| Key | Meaning |
|---|---|
| `name` | The name. Required, and not used twice. It is also the link to the register's diagram. |
| `offset` | Where the register is: a number such as `0x010`, or text like `"0x1000_0010"` (YAML does not allow underscores in a number). Required. |
| `width` | This register's width in bits, if it differs from the map's. |
| `access` | RW, RO and so on, for the register as a whole. Left out, it is taken from the fields when they all agree. |
| `reset` | The value after reset. Left out, it is worked out from the fields when every named field has a reset; reserved bits count as 0. |
| `desc` | What the register is for. |
| `fields` | The fields, lowest bit first, exactly as in a [register diagram](register.md#fields), plus `access`, `reset` and `desc` (below). |

A field takes the keys of a register diagram's field (`name`, `bits`, `attr`, `value`, `type`, `color`, `reserved`, `rotate`) and three that matter in a map:

| Key | Meaning |
|---|---|
| `access` | How software can use the field. It is the first note under the field in the diagram, and the **Access** column of the field table. |
| `reset` | The value after reset, the same as `value`: drawn under the bits, and listed in the table. Give one of the two. |
| `desc` | What the field is for: a column of the field table. It is not drawn in the diagram. A register diagram accepts it too and leaves it out. |

A `type` has one colour throughout the map, so every `RW` field is the same colour in every register. `style.colors` can name any type used anywhere in the map.

## What is checked

A map with a mistake shows the message above its source, and the editor marks the line. These are errors:

- an offset that is not a whole number, a register without a name or an offset, or one name used twice;
- two registers that overlap (each takes its width in bytes, rounded up, from its offset);
- anything wrong inside a register's fields, with the place named as `registers[1].fields[2]`.

`lore check` also warns when a register is not at a multiple of its own size, and about any text in a diagram that is cut short.

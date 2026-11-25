# Register examples

A tour of what [register diagrams](register.md) can do. Each diagram is a `register` code block, so you can open this file in the editor and change them.

## A control register

Fields are listed from the lowest bit up. A field with no name is reserved and hatched, and bits the fields do not reach are filled in as reserved, so this 16-bit register lists only 15. `attr` writes the access and reset value below each field, and `value` draws a field's value one digit under each bit.

```register
id: ctrl
title: CTRL
bits: 16
fields:
  - { name: EN, bits: 1, type: control, attr: [RW, "0"] }
  - { name: MODE, bits: 3, type: control, attr: [RW, "0b101"], value: 0b101 }
  - { bits: 4 }
  - { name: DIV, bits: 8, type: clock, attr: [RW, "0x10"] }
```

## Lanes and sideways names

A 32-bit register drawn as two lanes of 16, with the most significant bits in the top lane. A name that does not fit across a narrow field is turned sideways, so the rows are taller. `numbers: all` shows every bit number.

```register
title: STATUS
lanes: 2
numbers: all
fields:
  - { name: LINK_UP, bits: 1, type: RO, attr: RO }
  - { name: RESET_DONE, bits: 1, type: RO, attr: RO }
  - { name: SPEED_DET, bits: 2, type: RO, attr: RO }
  - { name: TX_BUSY, bits: 1, type: RO, attr: RO }
  - { name: RX_BUSY, bits: 1, type: RO, attr: RO }
  - { name: TX_PAUSED, bits: 1, type: RO, attr: RO }
  - { bits: 25 }
style:
  colors: { RO: stone }
  bit-width: 40
  row-height: 100
```

## A field across lanes

A field that crosses a lane is drawn in each part and named once, in the wider one.

```register
title: Address
bits: 32
lanes: 2
fields:
  - { name: OFFSET, bits: 12, type: addr }
  - { name: INDEX, bits: 12, type: addr, attr: "page index" }
  - { name: TAG, bits: 8, type: tag }
style:
  bit-width: 36
```

## The other way round, and restyled

`direction: lsb-left` draws bit 0 on the left, and `order: msb-first` lets you list the fields from the top, as some specifications do. This one also uses the vivid palette, solid fills and a larger base text size.

```register
title: Header flags
order: msb-first
direction: lsb-left
fields:
  - { name: PARITY, bits: 1, attr: RW }
  - { name: LEN, bits: 4, attr: RW }
  - { name: KIND, bits: 3, attr: RW }
style:
  palette: vivid
  font-size: 14
  font-weight: 600
  bit-width: 64
  fill: solid
```

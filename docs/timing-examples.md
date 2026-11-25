# Timing examples

A tour of what [timing diagrams](timing.md) can do. Each diagram is a `timing` code block, so you can open this file in the editor and change them.

## A handshake with arrows

Two control signals and a data bus. The arrows say what causes what, and the label on an arrow is written beside it. Signals with the same `type` share a colour: the first type takes the first colour of the palette.

```timing
id: handshake
title: Request and acknowledge
numbers: true
signals:
  - { name: clk, clock: rising }
  - { name: req, type: control, wave: "0 1 1 1 0 0 0" }
  - { name: ack, type: control, wave: "0 0 0 1 1 0 0" }
  - { name: data, type: data, wave: "x [A] . . [B] . x" }
arrows:
  - "req@1 -> ack@3: latency"
  - "ack@3 ~> data@4"
```

## Setup and hold, measured below

`phase` shifts a wave later by part of a tick, so data can change a little after the clock edge. A `<->` measure with `place: bottom` is drawn under the signals, with dotted lines down from the two points it measures. Dots mark the sampling edges, and the legend says what they mean.

```timing
title: Sampling a bus
grid: full
signals:
  - { name: clk, clock: rising }
  - { name: din, type: data, phase: 0.25, wave: "x [D0] [D1] [D2] x" }
marks: [clk@1, clk@2, clk@3]
arrows:
  - { from: din@1.25, to: din@2, kind: "<->", text: t_su, place: bottom }
  - { from: din@2, to: din@2.25, kind: "<->", text: t_h, place: bottom }
legend:
  - { mark: true, text: "rising edge: the data is sampled" }
style: { tick-width: 88 }
```

## Phases of a transfer

Regions shade a span of time across every signal, with a bracket and a label below. The `z` entries are a high-impedance bus, drawn as a dotted line, and one of them carries a label.

```timing
title: A bus transfer
signals:
  - { name: clk, clock: rising }
  - { name: sel, type: control, wave: "0 1 1 1 0 0" }
  - { name: en, type: control, wave: "0 0 1 1 0 0" }
  - { name: addr, type: data, wave: "z [0x10] . . z[idle] ." }
  - { name: rdy, type: control, wave: "0 0 0 1 0 0" }
regions:
  - "1..2: SETUP"
  - "2..3: WAIT"
  - "3..4: DONE"
marks: [clk@4]
legend:
  - { mark: true, text: "transfer completes" }
```

## Groups, unknown values and breaks

A group is a bracket and a name at the left. `x` is hatched, and `|` is a break in time, for a gap that is too long to draw.

```timing
title: A long frame
header: Not to scale
signals:
  - { name: clk, clock: rising }
  - group: Frame
    signals:
      - { name: valid, type: control, wave: "0 1 1 | 1 0 0" }
      - { name: payload, type: data, wave: "x [HDR] [DATA] | [CRC] x x" }
  - { name: error, type: fault, wave: "0 0 0 | 0 1 0" }
style: { colors: { fault: rose } }
```

## Colour, size and style

Everything about the look can be set under `style`: the palette, the colour of each type, line widths, text size and font, the height of a signal and the width of a tick. This one uses the vivid palette, a larger base text size and square bus ends.

```timing
title: Styled
signals:
  - { name: clk, clock: falling }
  - { name: cs_n, type: control, wave: "1 0 0 0 0 1" }
  - { name: mosi, type: data, wave: "z [CMD] [ADDR] [DATA] z z" }
style:
  palette: vivid
  line-width: 2.4
  font-size: 14
  font-weight: 600
  row-height: 44
  tick-width: 70
  bus-ends: square
  bus-fill: solid
```

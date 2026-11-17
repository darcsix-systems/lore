# Timeline examples

A tour of what [timelines](timelines.md) can do. Each chart is a `timeline` code block, so you can open this file in the editor and change them. Hover a chart for the dates behind each part, and for the HTML and SVG buttons that save it as a standalone file.

## A chip programme

One bar per chip, split into three stages. The ends of development and manufacture are uncertain, so they are hatched: development might finish up to two weeks either way, manufacture a week early or three weeks late. Tape-out and first silicon carry error bars of their own.

```timeline
id: chip-programme
title: Chip X programme
today: 2026-06-15
axis: { labels: [month, quarter, year] }
rows:
  - label: Chip X (main)
    start: 2026-01-05
    phases:
      - { name: Development, end: 2026-09-30, margin: 2w }
      - { name: Manufacture, duration: 4m, margin: -1w/+3w }
      - { name: Packaging, end: 2027-03, margin: 2w }
    milestones:
      - { name: Spec freeze, date: 2026-03-01 }
      - { name: Netlist signoff, date: 2026-08-14, symbol: circle }
      - { name: Tape-out, date: 2026-09-30, margin: 1w, symbol: flag }
      - { name: First silicon, date: 2027-01-20, margin: 2w/6w, symbol: star }
  - label: Chip X-lite
    start: 2026-04-01
    phases:
      - { name: Development, duration: 5m }
      - { name: Manufacture, duration: 3m, margin: 3w }
      - { name: Packaging, duration: 2m }
    milestones:
      - { name: Tape-out, date: 2026-09-01, margin: 2w, symbol: triangle }
  - label: Test board
    milestones:
      - { name: Layout done, date: 2026-05-10 }
      - { name: Boards back, date: 2026-11-02, margin: 1w }
```

A phase that has a `name` already used in another row gets the same colour, so the legend lists each stage once. A row with milestones but no phases is drawn as a thin track.

## The smallest useful timeline

One bar, three stages, no labels or title. Each phase starts where the one before ended.

```timeline
rows:
  - start: 2026-01
    phases:
      - { name: Development, end: 2026-07 }
      - { name: Manufacture, end: 2026-11 }
      - { name: Packaging, end: 2027-01 }
```

## Dates can be as vague as you are

A month, quarter or year works as a date. As a start it means the first day; as an **end** it means the end of that period, so `end: 2026-Q2` is the end of June.

```timeline
title: Roadmap by quarter
axis: { unit: quarter, labels: [quarter, year], format: long }
rows:
  - label: Platform
    start: 2026-Q1
    phases:
      - { name: Discovery, end: 2026-Q1 }
      - { name: Build, end: 2026-Q3 }
      - { name: Rollout, end: 2027-Q1 }
  - label: Tooling
    start: 2026-Q2
    phases:
      - { name: Prototype, end: 2026-Q3 }
      - { name: Hardening, end: 2027-Q2 }
```

## Setting the axis

### Weeks under months

For a short project. Weeks are numbered the ISO way and `week-start` can be `sunday`.

```timeline
title: Bring-up, six weeks
axis: { labels: [week, month] }
rows:
  - label: Board A
    start: 2026-09-07
    phases:
      - { name: Power-on, duration: 1w }
      - { name: Firmware, duration: 3w, margin: 4d }
      - { name: Validation, duration: 2w }
    milestones:
      - { name: First boot, date: 2026-09-11, symbol: star }
      - { name: Sign-off, date: 2026-10-16, margin: 3d/1w, symbol: flag }
```

### Years only, with no grid

A long view. `gridlines: tick` keeps only small ticks under the axis, and `none` removes them.

```timeline
title: Product generations
axis: { unit: year, gridlines: tick }
rows:
  - label: Gen 1
    start: 2022
    phases:
      - { name: Development, end: 2023 }
      - { name: Production, end: 2026 }
      - { name: Support, end: 2029 }
  - label: Gen 2
    start: 2025
    phases:
      - { name: Development, end: 2027 }
      - { name: Production, end: 2031 }
      - { name: Support, end: 2034 }
    milestones:
      - { name: Gen 2 launch, date: 2027, margin: 6m }
```

### Choosing the range

By default the axis fits the content. `range` sets it, and anything outside it is left out.

```timeline
title: The second half only
range: 2026-07 .. 2026-12
axis: { gridlines: none }
rows:
  - label: Chip X
    start: 2026-01-05
    phases:
      - { name: Development, end: 2026-09-30 }
      - { name: Manufacture, duration: 4m }
    milestones:
      - { name: Spec freeze, date: 2026-03-01 }
      - { name: Tape-out, date: 2026-09-30, symbol: flag }
```

The spec freeze is before the range, so it is not drawn, and the bar is cut at the left edge.

## Milestone symbols

All five, in the default colour and in chosen palette colours (`color: 0` to `7`).

```timeline
title: Symbols
axis: { unit: month, labels: [month] }
rows:
  - label: Default
    milestones:
      - { name: Diamond, date: 2026-01-20, symbol: diamond }
      - { name: Circle, date: 2026-03-20, symbol: circle }
      - { name: Triangle, date: 2026-05-20, symbol: triangle }
      - { name: Flag, date: 2026-07-20, symbol: flag }
      - { name: Star, date: 2026-09-20, symbol: star }
  - label: Coloured
    milestones:
      - { name: Rose, date: 2026-02-10, color: 3 }
      - { name: Green, date: 2026-04-10, color: 4, symbol: circle }
      - { name: Violet, date: 2026-06-10, color: 5, symbol: triangle }
      - { name: Amber, date: 2026-08-10, color: 2, symbol: star }
```

## Gaps, and colours you choose

A phase with its own `start` leaves a gap after the one before. `color` picks from the palette: 0 indigo, 1 teal, 2 amber, 3 rose, 4 green, 5 violet, 6 sky, 7 slate.

```timeline
title: Two phases of work with a pause
rows:
  - label: Study
    phases:
      - { name: Survey, start: 2026-01, end: 2026-03, color: 6 }
      - { name: Analysis, start: 2026-05, end: 2026-08, color: 4 }
      - { name: Report, start: 2026-09, end: 2026-11, color: 7 }
    milestones:
      - { name: Interim findings, date: 2026-03, margin: 2w, symbol: diamond }
      - { name: Published, date: 2026-11, symbol: star, color: 2 }
```

## Crowded milestones

Labels that would overlap are stacked in levels above the bar, with a thin line down to the symbol.

```timeline
title: Release week
axis: { unit: day, labels: [day, month] }
rows:
  - label: v2.0
    start: 2026-03-02
    phases:
      - { name: Freeze, duration: 3d }
      - { name: Testing, duration: 4d }
      - { name: Release, duration: 2d }
    milestones:
      - { name: Code freeze, date: 2026-03-02 }
      - { name: Beta 1, date: 2026-03-04, symbol: circle }
      - { name: Beta 2, date: 2026-03-06, symbol: circle }
      - { name: RC, date: 2026-03-09, symbol: triangle }
      - { name: Ship, date: 2026-03-12, symbol: flag, margin: 1d }
```

## When something is wrong

A mistake in a timeline is shown above its source, saying what is wrong, and `lore check` reports it. That is not shown here, so that this folder checks clean. Try it by misspelling a key in one of the blocks above, such as `phasez`, then look at the page.

See [Timelines](timelines.md) for every key, and for saving a chart as a file.

# Timelines

A timeline is a Gantt-style chart where one bar can have several coloured stages, with milestones on it and margins of error on the dates. It suits a process whose sub-tasks you don't want to list, such as a chip going from development through manufacture to packaging.

You write it as YAML in a code block. Lore draws it as an SVG with a transparent background, in the viewer, in the editor preview, and in PDFs. You can also save one as a standalone HTML page or SVG file.

## Writing one

In Markdown, use a `timeline` code block. In AsciiDoc, use `[source,timeline]`.

````markdown
```timeline
id: chip-x
title: Chip X programme
today: true
rows:
  - label: Chip X
    start: 2026-01-05
    phases:
      - { name: Development, end: 2026-09-30, margin: 2w }
      - { name: Manufacture, duration: 4m, margin: -1w/+3w }
      - { name: Packaging, end: 2027-03 }
    milestones:
      - { name: Spec freeze, date: 2026-03-01 }
      - { name: Tape-out, date: 2026-09-30, margin: 1w, symbol: flag }
      - { name: First silicon, date: 2027-01-20, margin: 2w/6w, symbol: star }
```
````

```asciidoc
[source,timeline]
----
title: Chip X programme
rows:
  - label: Chip X
    ...
----
```

### Top level

| Key | Meaning |
|---|---|
| `title` | Shown above the chart. |
| `id` | A short name for exporting this timeline (see below). Optional. It cannot be only digits, because a number means a position. |
| `types` | Colours for kinds of task (see *Types and colours*). Optional. |
| `rows` | The bars. At least one, at most 40. |
| `start` | Where the axis begins, such as `2026-03`. Work that began earlier is cut off at that edge and marked with an arrow, so a long task that is nearly done does not take up the chart. The end still fits the content. Not with `range`. |
| `range` | `2026-01 .. 2027-06`. By default the axis fits what is drawn, rounded out to whole units. |
| `today` | `true` for the current date, or a date. Draws a dashed line. |
| `axis` | How the time axis looks (below). |

Unknown keys are an error, so a typo is caught instead of ignored.

### Rows

| Key | Meaning |
|---|---|
| `label` | Shown at the left. |
| `start` | Where the first phase begins. Later phases begin where the one before ends. |
| `type` | The kind of task. Its phases are shades of that type's colour. Optional. |
| `phases` | The stages of the bar, in order. |
| `milestones` | Symbols placed on the bar. |

### Phases

| Key | Meaning |
|---|---|
| `name` | Shown on the bar. It can be long and descriptive. |
| `id` | Optional short token (letters, digits, `-`, `_`; unique in the row) that a milestone's `after` can use instead of the long name. |
| `start` | Optional. Defaults to the end of the previous phase, or the row's `start`. Set it to leave a gap. |
| `end` or `duration` | Exactly one. A duration is `10d`, `6w`, `4m` or `2y` (months and years are calendar months). |
| `margin` | How uncertain the **end** is (below). |
| `type` | The kind of task, if this phase differs from its row. |
| `color` | One colour for this phase alone, overriding its type: a name, a number or hex (below). |

### Milestones

| Key | Meaning |
|---|---|
| `name` | Required. |
| `date` or `after` | Exactly one. `after` is the `id` (or the name) of a phase in the same row: the milestone sits at the end of it, so you need not work out the date, and it moves with the phase. |
| `symbol` | `diamond` (the default), `circle`, `triangle`, `flag` or `star`. |
| `margin` | How uncertain the date is. |
| `color` | A palette number 0 to 7 (below). Milestones are white by default. |

Labels that would overlap are stacked in levels above the bar. A milestone outside the axis range is left out. A phase that runs past either edge of the axis is cut there and shows a small arrow pointing out; its tooltip still gives the real dates.

### Dates

`2026-03-14` is a day, `2026-03` a month, `2026-Q2` a quarter, `2026` a year. As a start, a month, quarter or year means its first day. As an **end**, it means the end of it, so `end: 2026-09` is the end of September. All dates are calendar dates with no time zone.

### Margins

A margin says how far a date might move. `2w` means up to two weeks either way. `-1w/+3w` (or `1w/3w`) means up to one week early and three weeks late. Units are `d`, `w`, `m` and `y`.

On a milestone, the margin is drawn as an error bar with end caps. On the end of a phase, it is drawn as a hatched zone across the join. The tooltip on each says the dates it covers. The axis range always includes the margins.

## Writing one in the editor

In the app's editor, a timeline block gets help as you write it, in both Markdown and AsciiDoc:

- **Insert.** The **Timeline** button in the toolbar puts a complete example below the cursor, ready to change. Its fields are selected one after another: type to replace one, and press `Tab` for the next. Typing `timel` at the start of a line offers the same block, and `Ctrl+Space` offers it from `t`.
- **Colours.** Keys, dates, lengths such as `2w` or `-1w/+3w`, symbols and units, text, brackets and comments each have a colour.
- **Suggestions.** On a new line, or after `{` or a comma, the editor suggests the keys that fit where you are: a phase's keys inside `phases`, a milestone's inside `milestones`, and so on, leaving out those you have already written. After a colon it suggests values: the five symbols, the units and formats for the axis, the eight colours by number and name, typical margins and lengths, and today's date, month, quarter and year for a date. A line of help is shown beside each key. `Ctrl+Space` asks for suggestions when none have appeared; `Esc` closes them.
- **Mistakes.** A mistake is underlined where it is, a moment after you stop typing, with the reason in a tooltip. The preview shows the same message above the source. This uses the same parser as the server, so what it accepts is what is drawn.

The editor does not suggest anything for free text such as a title, a label or a name, or inside a comment or a quoted string.

The help applies to a block written at the top level of the document: a fenced block whose first word is `timeline` in Markdown, or a `[source,timeline]` block in AsciiDoc. A timeline inside a list item or a quotation is still drawn, but the editor gives it no colours, suggestions or live check; the preview shows its mistakes.

## The time axis

```yaml
axis:
  unit: quarter            # day | week | month | quarter | year | auto
  labels: [quarter, year]  # up to three rows of labels, in any order
  format: long             # short | long | numeric
  gridlines: full          # none | tick | full
  week-start: monday       # monday | sunday
```

- **`unit`** is the finest division: the spacing of the grid lines. The default, `auto`, picks the finest unit that gives about 24 divisions or fewer, so a year and a half gets months and ten years gets years.
- **`labels`** are the rows of labels, drawn coarsest at the top. The default is the unit plus the one above it (months under years, quarters under years, days or weeks under months). `labels: [week, month, year]` gives three rows. If you set `labels` but not `unit`, the finest label is the unit.
- **`format`** chooses how each label is written: `short` (`Q2`, `Jan`, `W12`), `long` (`Q2 2026`, `January`, `Week 12`) or `numeric` (`2`, `01`, `12`). If a label does not fit its cell, the next shorter form is used, and if none fits it is left out.
- **Weeks** are numbered the ISO way. With `week-start: sunday`, a week takes its number from the Monday after it.
- Units can be written in the plural (`months`). An axis that would need more than 400 divisions is refused, with a message to use a coarser unit.

## Types and colours

Give each kind of task a `type`, on the row or on a single phase, and everything of that type is drawn in the same family of colours:

```timeline
title: Two kinds of task
types:
  hardware: teal
  software: [indigo, "#d63053"]
rows:
  - label: Chip
    type: hardware
    start: 2026-01
    phases: [{ name: Design, end: 2026-04 }, { name: Fab, end: 2026-08 }, { name: Test, end: 2026-10 }]
  - label: Firmware
    type: software
    start: 2026-03
    phases: [{ name: Design, end: 2026-05 }, { name: Code, end: 2026-09 }, { name: Test, end: 2026-11 }]
```

- **One colour** in `types` gives shades of it, darkest for the first phase name of that type and lighter for the next, up to six.
- **Two colours** (a list) ramp from the first to the second across the phase names of that type.
- A colour is a **name** (`indigo`, `teal`, `amber`, `rose`, `green`, `violet`, `sky`, `slate`), a **number** 0 to 7 in that order, or **hex** such as `#0a8` or `#00aa88`.
- **Defaults.** A type you do not list takes the next palette colour, in the order the types first appear. Phases with no type are coloured by name, as before. The same phase name has the same shade in every row of its type.
- **Legend.** It lists the types (a ramp shows both its colours), not the phases, which are named on the bars. Phases with no type are listed by name.
- **Reserving a colour.** A phase of no length (`duration: 0d`, or `end` equal to `start`) is not drawn, does not widen the axis and is not in the legend, but it still takes its place in the colour sequence of its type. Put one first to push the real phases onto later shades, or use it to make two rows agree on which shade a name gets.
- A phase's own `type` beats its row's, and its own `color` beats both.

## Colours and backgrounds

The background is always transparent. In the app, text and grid lines follow your theme. The default colours are fixed mid-tones, chosen to read on both dark and light pages, and are the same in every theme. Colours you set under `types` are used as written, in every theme, so pick ones that suit both.

In a PDF the chart uses fixed print colours. PDF styling never reads themes.

## Saving a timeline as a file

In the app, hover a timeline and use the strip above it: **HTML**, **SVG** or **PNG**, and which colour scheme the file is for. (A PNG is made by the PDF engine; see [Saving a diagram as a file](timing.md#saving-a-diagram-as-a-file).) If the file changed after the page was drawn, the app refuses and asks you to reload, so you never get a different timeline from the one you chose. From the command line:

```sh
lore export plan.md --list-timelines                  # number, id and title of each
lore export plan.md --timeline chip-x -o chip.html    # by id
lore export plan.md --timeline 2 --format svg         # by number, counting from 1
lore export plan.md --timeline 1 --scheme dark
```

With one timeline in the document the number is `1`. A timeline is chosen by `id` or number; the id must be unique in the document to be used. The format comes from `--format`, or from the name given to `-o`, which must end in `.html`, `.htm`, `.svg` or `.png` (if you give both, they must agree). The file goes to `-o`, or to the folder you ran the command from. If that is inside the repository, Lore warns, because the file will show up as untracked.

The files need nothing else: no script, no network, no web fonts. Drawn text uses the system sans-serif font.

- **HTML** is a page holding the chart, for hosting, or for showing in a frame.
- **SVG** is the chart alone with its styles inside, for an image slot. It is 960 units wide and scales to whatever width you give it. Its colours are written out, with no CSS variables, so vector editors and converters can open it. With `auto` it holds the light colours and the dark ones under a `prefers-color-scheme` media query. Only a browser applies that query, so anywhere else you get the light version: choose `light` or `dark` for those uses.
- **Colour scheme.** `auto` (the default) follows the viewer's light or dark setting. A page shown in a frame, or an image on a page, cannot see the surrounding page's theme, so if you know it, choose `--scheme light` or `--scheme dark`. The background is transparent either way.

### Putting it on SharePoint or another site

Lore has no SharePoint-specific code, and this has not been tried there. In general: an SVG works anywhere an image does; an HTML file works anywhere it can be shown as a page or in a frame. Some SharePoint setups serve HTML files from document libraries as downloads instead of displaying them. If yours does, use the SVG in an image part, or host the HTML on a site that serves it as a page.

## Mistakes

A mistake in a timeline is shown above its source in the document, saying what is wrong and where. `lore check` reports it as an error. A timeline with a mistake cannot be saved as a file.

## Limits

A timeline source is at most 64 KB, with at most 40 rows, 24 phases and 40 milestones per row, and a range of at most 60 years. YAML anchors and aliases are not allowed.

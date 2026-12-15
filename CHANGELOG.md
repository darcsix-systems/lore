# Changelog

## 1.0.0

The first stable release, and the first with a public repository and release archives. From 1.0.0 the syntax of the diagram blocks is kept compatible: a block that draws in 1.0 draws in every 1.x release.

- **Security updates of two dependencies**: DOMPurify 3.5.1 (used by Mermaid) and ws 8.23.2 (used by the PDF export's browser connection), for advisories reported against the versions before.
- **Preview from your own editor: `lore lsp`.** A language server on standard input and output. An editor sends it the text of its open Markdown and AsciiDoc documents, unsaved edits included, and `lore.openPreview` opens a page that shows the document the editor is on, as it is typed, at the cursor line (the `lore/cursor` notification). Nothing listens on the network until a preview is asked for, every preview link works once, and lore saves nothing the editor sends. The Neovim plugin is [lore.nvim](https://github.com/darcsix-systems/lore.nvim). Design in `PLAN.md` section 11; protocol version 1. See [Writing in your own editor](docs/user-guide.md#writing-in-your-own-editor).
- **Release archives.** From 1.0.0, each version tag makes a GitHub release with `lore-X.Y.Z.tar.gz` and `.zip` (the source plus the full licence texts), `SHA256SUMS`, and the changelog section as notes, after the tests pass and an install from the archive works. The [installing guide](docs/installing.md) says how to install and update from one. CI's GitHub actions are now on versions that run on Node 24.
- **Apache-2.0.** Lore is licensed under the Apache License 2.0: `LICENSE`, `NOTICE`, `THIRD_PARTY_NOTICES.md` (every shipped dependency and its licence, kept current by a test that also refuses a licence we have not accepted; `npm run licenses` collects the full texts for a release), the licence and repository fields of `package.json`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, and issue and pull-request templates.
- **`lore import-wavedrom` reads WaveDrom logic diagrams** (`assign`) and prints a `logic` block: names that are read become inputs, names that are assigned become outputs, operators (`& | ^ ~& ~| ~^ ~ =` and the gate names `AND`, `NAND`, `INV`, ...) become gates, a gate with more than eight terms is built from several, and what cannot be carried across is reported.
- **Tidier logic diagrams.** Inputs now stand level with what they feed, which shortens wires and removes most of the jogs next to the gates. A wire takes the direct route unless a part is in its way, which fixes wires that looped round the long way in small diagrams such as the example in the guide.
- **Block diagrams and state machines are drawn with right-angled arrows with rounded corners**, not curves. Arrows that leave one box (or arrive at one) share a trunk and one crossbar with a drop to each box, as in an organisation chart; other arrows between the same two columns get tracks of their own, and a label sits on the longest straight run. Boxes that tie are placed in the order they were written. An arrow that runs back against the others (the way out of a cycle, such as `reset` back to `Idle`) goes round the outside of the diagram instead of through the middle.

## 0.7.0

- **Logic diagrams.** A `logic` code block (Markdown) or `[source,logic]` block (AsciiDoc) draws a digital circuit: AND, OR, NAND, NOR, XOR, XNOR, NOT and buffer gates, multiplexers and demultiplexers, flip-flops and latches, RAM, ROM and FIFO memories, an ALU, top-level inputs and outputs, ports of lower-level modules, generic blocks with any label and pins, and dashed module frames. Wires are text (`a -> g1.a`, `g1 -> out: sum`), buses are drawn thicker with their width, signals run left to right, the inputs of a gate are ordered to avoid crossings, and wires are routed in right angles from pin to pin. Same palette, style settings, export (HTML, SVG, PNG, `--logic`), PDF handling and editor help (a **Logic** button) as the other diagrams. Made for small and medium schematics; there is no manual placement. See [docs/logic.md](docs/logic.md).
- **Logo on the PDF cover at the left or the right.** `logo-position: left | right` in the `pdf:` block of `config/team.yaml`. `lore doctor` now says whether the logo loaded.
- **Installing.** `install.sh` and `install.ps1` take `--bin-dir` / `-BinDir` (and `-AllUsers` on Windows for an administrator install, `--no-link` / `-NoLink` to build only), and say plainly when they cannot write where asked. New `uninstall.sh` and `uninstall.ps1`, `lore update` (and `lore update --check`) and `lore --version`. A new [installing guide](docs/installing.md) covers per-user, shared (`/opt`) and offline installs. CI installs into a read-only `/opt` and uses it as another user, and tests both installers and uninstallers on macOS and Windows.

## 0.6.1

- **Vim keys in the editor.** A **Vim keys** button in the edit bar turns on vim's movement, search, replace, undo and delete keys (and `:w`, `:q`). Off by default; the choice is kept in the browser.

## 0.6.0

- **Block diagrams and state machines.** A `block` or `state` code block (Markdown) or `[source,block]` / `[source,state]` block (AsciiDoc) draws boxes joined by arrows, laid out for you in the direction you choose. Arrows are lines of text (`CPU <-> Bus: AXI`, `Idle -> Run: start`; `->`, `<->`, `-`, `..>`), boxes take a type for colour, notes and a `contains` list that draws a frame round others (a subsystem, or a composite state). A state machine has `(*)` start and end marks and loops for a transition to the same state. Same pastel palette, style settings, export (HTML, SVG, PNG, `--block`, `--state`), PDF handling and editor help (**Block** and **State** buttons) as the other diagrams. Mermaid still works. See [docs/graphs.md](docs/graphs.md). Layout is by [dagre](https://github.com/dagrejs/dagre) (MIT), the one new dependency.
- **The diagram under the cursor, drawn alone.** In the editor, a small panel shows the timeline, timing diagram, register diagram, register map or memory map the cursor is in, drawn as you type by the same code as in the document (`POST /api/diagram`), with any mistake in words and the text that does not fit as a warning. The **Diagram preview** button turns it off.
- **Rename updates links.** When other documents link to a document you rename or move, Lore lists the links that would change and asks. **Rename and update links** rewrites them (Markdown links, images, reference definitions and HTML `href`/`src`; AsciiDoc `xref:`, `link:`, `image:`, `include::` and `<<file.adoc#id>>`) and also recounts the moved document's own relative links for its new folder; **Rename only** works as before. Nothing is rewritten without the yes, a document that changed meanwhile is skipped, and code blocks are never touched.
- **Save a diagram as a PNG.** The export strip over a timeline, timing diagram, register diagram or memory map has a **PNG** button, and `lore export` takes `--format png` (or an `.png` name) and `--scale 1` to `4`. The picture is transparent and twice the size by default, made by the PDF engine, so the engine must be installed; with no scheme chosen it uses the light colours.
- **Memory maps.** A `memory` code block (Markdown) or `[source,memory]` block (AsciiDoc) draws an address space as a column of regions: names, first and last addresses, sizes (`64K`, `1M`, `2G` or hex), types in the pastel palette, notes under a name, and the unmapped space between regions as a hatched strip. Regions can be drawn in equal, logarithmic or linear heights, with the highest or lowest address on top. Save one as standalone HTML or SVG, or with `lore export <file> --memory <id|n>` (and `--list-memories`). Editor help comes with it (a **Memory** button, colours, completion and a live check). See [docs/memory.md](docs/memory.md).
- **Register maps.** A `regmap` code block (Markdown) or `[source,regmap]` block (AsciiDoc) lists the registers of a block as a table with address, name, reset value, access and description, and draws a diagram and a table of fields for each register that has fields. A register's reset and access are worked out from its fields when they agree, types share one colour across the map, and overlapping registers are an error. Register fields take new `access`, `reset` and `desc` keys. Editor help (a **Reg map** button, colours, completion and a live check) comes with it. See [docs/regmap.md](docs/regmap.md).
- **`lore check` warns about diagram text that does not fit.** A bus label, a group name, a register field name or a note that is cut short or left out is reported with the line of the block, and two register fields with one name are noted. Warnings only: the diagram still draws.
- **Fixed on Windows:** the `lore` command failed to start (it loaded its code by a bare path). The git root is now reported with Windows separators. The build, unit tests and browser checks now run on Linux, macOS and Windows in CI (`.github/workflows/ci.yml`).
- `lore import-wavedrom` handles more of WaveDrom's own examples: signals that share a name get ids so an edge can say which, a line of only `node` letters anchors to the signal above it, and the `+` edge reads as a measure. A register `attr` can have up to 12 lines.

## 0.5.0

- **Register diagrams.** A `register` code block (Markdown) or `[source,register]` block (AsciiDoc) draws the fields of a register: boxes sized by their bit width, with names, bit numbers, access and reset notes below, a value drawn as one digit per bit, and reserved bits hatched. A wide register splits into lanes, a field that crosses a lane is drawn in each, and a name that does not fit across a narrow field turns sideways. Fields are listed from the lowest bit up, as WaveDrom lists them, and drawn highest bit first, with a setting to flip either. They use the same pastel palette and `style` settings as timing diagrams. See [docs/register.md](docs/register.md) and [docs/register-examples.md](docs/register-examples.md).
- **Save a register diagram as a file.** Standalone HTML or SVG, from the strip over each diagram or `lore export <file> --register <id|n>` (and `--list-registers`).
- **`lore import-bitfield`.** Turns a WaveDrom register diagram (the bitfield list of fields, or the `reg` object of WaveJSON) into a `register` block, and lists what it could not carry across.
- **Writing a register diagram in the editor.** Colours, suggestions, a **Register** button that inserts an example, and a live check.
- `lore check` reports mistakes in register diagrams, with the line in Markdown.
- The example specification draws `MAC_CTRL` and `MDIO_CTRL` as register diagrams next to their tables.
- **Lanes size themselves.** Unless you set `row-height`, each lane is as tall as the sideways names in it need, so a mostly reserved lane no longer matches a tall one. New `lane-order: lsb-top` puts the lowest bits on top.
- `lore import-bitfield` now carries `vflip`, `vspace` and `compact` across; only `label` and similar are reported as dropped.
- **Fixed:** the export strip over a timing diagram only appeared on keyboard focus or a touch screen, not when the pointer was over it.

## 0.4.0

- **Timing diagrams.** A `timing` code block (Markdown) or `[source,timing]` block (AsciiDoc) draws clocks, bits, buses with values, unknown and high-impedance states, and breaks in time, one entry per tick. Arrows, curved arrows and measures join points on the signals; regions shade spans of time with a label below; marks and a legend explain sampling edges. Signals are coloured by type from a soft pastel palette made for dark pages, which deepens on light pages and in PDFs. Line widths, text size, font and weight, tick width, row height and bus shapes are set under `style`. See [docs/timing.md](docs/timing.md) and [docs/timing-examples.md](docs/timing-examples.md).
- **Save a timing diagram as a file.** Standalone HTML or SVG, from the strip over each diagram or `lore export <file> --timing <id|n>` (and `--list-timings`). The files need nothing else and have a transparent background.
- **`lore import-wavedrom`.** Turns a WaveDrom diagram (its JSON, or the looser JavaScript notation) into a `timing` block, and lists what it could not carry across.
- **Writing a timing diagram in the editor.** The same help as for timelines: colours (each entry of a wave is coloured), suggestions, a **Timing** button that inserts an example, and a live check.
- `lore check` reports mistakes in timing diagrams, with the line in Markdown.
- **Fixed:** a `.lore.yaml` `paths` pattern made of many `**` segments could hang the server. Patterns are now matched by folder without a regular expression.
- **Fixed:** a document inside a new, untracked folder was shown as clean, although its PDF is marked DRAFT.
- **Fixed:** a file that is not valid UTF-8 could be saved over with replacement characters, and showed a false "changed on disk". It is now refused for editing.
- **Fixed:** the reading position was lost whenever the window regained focus or the document was reloaded unchanged.
- **Fixed:** a link inside a repo that leads into `.git` could be followed by an image paste or a new document. A rename could also replace a link to the file itself.
- **Fixed:** pasted images in a folder with a space or bracket in its name did not show, scroll sync drifted around code blocks, a malformed image file name gave a server error and an upload without a length was read without a limit, and a settings file with a mistake in it was overwritten by the next change instead of being left alone.

- **Zero-length phases.** A phase with `duration: 0d` (or `end` equal to its start) is no longer an error: it is not drawn, but it still takes a shade in its type, so you can steer which colour each real phase gets.
- **Phase ids.** A phase can have a short `id` besides its descriptive `name`; a milestone's `after` finds a phase by id (or name).
- **Milestones can follow a phase.** `after: Build` puts a milestone at the end of that phase in its row, instead of a `date`.
- **Timeline legend shows types.** Where phases have a type, the legend lists the types instead of every phase name; phases with no type are still listed by name.
- **Timeline start date.** `start: 2026-03` at the top of a timeline begins the axis there. Tasks that began earlier are cut at the edge with an arrow, so a nearly finished long task no longer takes up the chart. Bars cut by `range` get the same arrows.
- **Timeline types.** A row or phase can have a `type` (hardware, software, ...), and everything of one type is drawn in shades of one colour. Colours default to the palette and are set under `types:`, by name, number or hex; give two colours to ramp between them. See [docs/timelines.md](docs/timelines.md).
- **Example specification.** `docs/examples/ethernet-mac-spec.md` is a worked technical specification for a fictional Ethernet MAC core, using tables, maths, code in four languages, ten Mermaid diagrams, eight timing diagrams (written as `timing` blocks), and three timelines. Open the project in Lore to read it, or export it to PDF.
- **Fixed:** a Markdown document with a footnote could not be exported to PDF ("The PDF has no destination for the heading footnote-label"). The hidden "Footnotes" heading is now left out of the contents.
- **Fixed:** Mermaid pie charts, bar charts and packet diagrams were close to unreadable in dark themes: near-black slices, cream bars, and black text on a dark page. They now use the same palette as timelines, and text in the page's colours.

## 0.3.0

- **Timeline diagrams.** A `timeline` code block (Markdown) or `[source,timeline]` block (AsciiDoc) draws a Gantt-style bar whose stages are coloured separately, with milestone symbols and margins of error on dates. The axis can be set to days, weeks, months, quarters or years, with up to three rows of labels. The background is transparent and the colours suit dark themes. See [docs/timelines.md](docs/timelines.md).
- **Save a timeline as a file.** Standalone HTML or SVG, from the strip over each timeline in the app or `lore export <file> --timeline <id|n>`. The files contain no script and make no network requests.
- `lore check` reports mistakes in timelines. In Markdown it gives the line of the field that is wrong; in AsciiDoc, which has no line numbers in `lore check`, it names the document only.
- **Writing a timeline in the editor.** Colours for the YAML, suggestions for keys and values with a line of help for each, a **Timeline** button that inserts a complete example with its fields to tab through, and a live check that underlines a mistake where it is.

## 0.2.0

- **`lore doctor`** also lists the repos that are open, and warns about any without a `.lore.yaml` id or that are not git repositories.
- **Search** results show the section a match is in, and open scrolled to it.
- **Images folder.** A setting in the editor's toolbar for where pasted images go: relative to the document, or from the repo root with a leading `/`.
- **AsciiDoc** is coloured in the editor.
- **New documents and Rename** from the app. Nothing is ever replaced, and links in other documents are not updated, so run `lore check` afterwards.

## 0.1.0

The first release. Tested on Linux only; Windows 11 and macOS are supported but untested.

- **Viewer.** Markdown, AsciiDoc and HTML documents from any number of git repos, with tables, admonitions, code highlighting, maths and Mermaid. HTML is shown as authored, in a sandbox with scripts off. The server listens on 127.0.0.1 only, behind a one-use login link, and renders untrusted documents safely.
- **Themes.** Built-in dark and light themes, a theme editor with live preview and a contrast check, and personal themes that can be exported.
- **Repos.** The current folder, `--repo` for one session, saved repos, a workspace folder, and a team list with clone commands for repos not yet cloned. `repo://` links between repos.
- **PDF export.** One official style, a cover, contents with page numbers, bookmarks and a footer with repo, file, branch, tag and commit. DRAFT marking when the document or anything it used differs from the commit. `lore export`, with `--strict`.
- **Authoring.** An editor with a live preview, scroll sync, safe saving with conflict prompts, outside changes picked up, and image paste.
- **Search.** Full-text search across the open repos from `Ctrl+K`.
- **`lore check`.** Finds broken links, anchors, images and includes, and AsciiDoc warnings. Exit status for scripts and CI.
- `npm run dev` for working on the tool.

# Changelog

## Unreleased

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

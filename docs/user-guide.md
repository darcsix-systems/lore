# User guide

## Opening documents

Run `lore` inside a git repository and your browser opens on its README. The sidebar lists the Markdown, AsciiDoc and HTML documents in the repo; the box above it filters the list by file name. A list of headings for the open document sits on the right.

- **Markdown** and **AsciiDoc** are rendered in your theme. Both support tables, admonitions, code highlighting, maths (KaTeX), Mermaid diagrams and [timelines](timelines.md).
- **HTML** files are shown as their author wrote them, inside a sandbox with scripts and remote resources turned off. They are not themed.
- A link to a document that does not exist is shown in red and cannot be followed. Images from other websites are not loaded; the page says how many were blocked.

Documents are read from disk each time. Switch branches, pull or edit in another program and the page updates within a few seconds.

## Search

Press `Ctrl+K` (`Cmd+K` on a Mac), or `/` when you are not typing, or click the magnifying glass. Type a few words. Every word must match somewhere in the title, headings, text or file path, and titles count most. Typing the start of a word is enough, and a small typo in a longer word is forgiven.

Use the arrow keys and `Enter` to open a result, or `Esc` to close. A result shows the section the match is in, and opens scrolled to it. With more than one repo open you can search all of them or only the one you are in.

Search covers the same files the sidebar lists. It does not look inside folders like `node_modules`, and it follows no symlinks.

## Editing

Open a Markdown or AsciiDoc document and click **Edit**. The editor sits beside a live preview made by the same code that renders the finished page. Scrolling one side moves the other.

- `Ctrl+S` or **Save** writes the file. Nothing is written before that.
- **Vim keys** in the edit bar turns on vim's keys in the editor: `h j k l`, `w b`, `gg G` and `%` to move, `/` and `?` to search, `u` and `Ctrl+R` to undo and redo, `dd`, `x` and `d` with a motion to delete, `r`, `cw` and `:s/old/new/` to replace, `i` to type, and `Esc` to leave typing. `:w` saves and `:q` closes the editor. It is off until you turn it on, and the choice is kept in this browser.
- **Done** closes the editor. It asks first if you have unsaved changes.
- Paste or drop an image and it is saved in an `images` folder next to the document, with a link inserted. PNG, JPEG, GIF and WebP are accepted. An image never replaces a file that is already there. The **Images** box in the editor's toolbar changes the folder: a plain name such as `media` is relative to the document, and a name starting with `/`, as in `/assets/images`, counts from the root of the repo. It is a personal setting, kept with your theme, not something a repo can set.
- Saving does not commit. The change shows up as a modified file, and the toolbar says so. Commit it yourself.

**If the file changes underneath you.** Another editor, a `git pull` or a branch switch can change the file while it is open. If you have no unsaved edits, the editor reloads quietly. If you do, it asks whether to keep yours or use the version on disk. If you save when the file has changed since you opened it, nothing is written until you choose: keep mine and save, use the disk version, or carry on editing.

AsciiDoc is coloured as you type: titles, attribute lines, block delimiters, listing blocks, lists, admonition labels, inline formatting and links.

**Timelines.** Inside a `timeline` block the editor helps you write the YAML: it colours keys, dates and lengths, suggests the keys that fit where you are and the values that fit each key, and underlines a mistake as you type, with the reason in a tooltip. The **Timeline** button in the toolbar inserts a complete example with its fields selected, and `Tab` moves from one to the next. See [Timelines](timelines.md#writing-one-in-the-editor).

**Timing diagrams** get the same help inside a `timing` block, and each entry of a wave is coloured by what it is. The **Timing** button inserts an example; typing `timin` at the start of a line offers it too. See [Timing diagrams](timing.md). The **Register** button does the same for a `register` block (see [Register diagrams](register.md)). When the cursor is inside any of these diagram blocks, the diagram is also drawn alone in a small panel over the preview as you type, with the mistake in words under the last good drawing; the **Diagram preview** button turns the panel off.

HTML documents cannot be edited here.

### New documents and renaming

The **+** beside the file filter makes a new document. Type its path, folders included, ending in `.md` or `.adoc`; the folders are created if they do not exist. It starts with a title line, and opens straight in the editor. A name that already exists is refused, so nothing is ever replaced.

**Rename** in the top bar renames or moves a document. The extension has to stay the same, and again nothing is replaced. If other documents link to it, or it links to files that would be out of reach from its new folder, Lore lists what would change and asks: **Rename and update links** rewrites those links in the same step, and **Rename only** leaves them for `lore check` to find. Nothing is rewritten until you choose, a document that changed since the list was made is skipped and reported, and a link in a code block, a link to another site and a link to an anchor on the same page are never touched. Markdown links, images, reference definitions and HTML `href`/`src`, and AsciiDoc `xref:`, `link:`, `image:`, `include::` and `<<file.adoc#id>>` are understood; links to this repository from other repositories (`repo://`) are not. Git sees a rename as a removed file and a new one until you stage both.

Names cannot start with a dot, contain characters such as `: * ? " < > | \`, use names Windows reserves (`con`, `nul`, ...), or go in folders such as `node_modules`, `build` or `dist`, because those are not shown in the sidebar. Nothing can be created or moved outside the repo, or outside the `paths` its `.lore.yaml` lists. There is no delete: removing a file is for your file manager or git.

## Writing in your own editor

`lore lsp` lets an editor show its open document in Lore's preview, with unsaved changes, while you type. The editor starts it; you don't run it yourself. For Neovim, install the [lore.nvim](https://github.com/darcsix-systems/lore.nvim) plugin; any editor that speaks the Language Server Protocol can use it.

- Ask the editor for a preview (`:Lore preview` in Neovim). A browser page opens with the document, drawn by the same code as the viewer and the PDF, diagrams included.
- The page follows the editor: it changes as you type, moves to the document you switch to, and keeps the line the cursor is on in view.
- Links in the page open the normal viewer.
- Lore never saves anything from the editor. Saving, and the file on disk, are the editor's business.
- The link the editor opens works once, like the link `lore` prints. Ask for a preview again for a new one. When the editor closes, the page says so and stops changing.

Documents outside a git repo are shown from their own folder. A repo's `.lore.yaml` `paths` apply as usual: a document outside them is not shown.

## Timelines

A `timeline` code block draws a bar chart of stages, milestones and margins of error, with a transparent background that suits dark themes. Hover one to save it as a standalone HTML, SVG or PNG file. [Timelines](timelines.md) has the format and the command line. For a whole document that uses them, with timing diagrams, block diagrams, tables, maths and code, see the [example specification](examples/ethernet-mac-spec.md).

## Timing diagrams

A `timing` code block draws signals over time: clocks, bits, buses, and the arrows, measures and shaded regions that explain them. It has a soft pastel palette for dark themes, which deepens on light themes and in PDFs, and it can be restyled. Hover one to save it as a standalone HTML, SVG or PNG file. [Timing diagrams](timing.md) has the format, and [`lore import-wavedrom`](timing.md#importing-a-wavedrom-diagram) turns a WaveDrom diagram into one.

## Register diagrams

A `register` code block draws the fields of a register: their widths, names, access, reset values and bit numbers, in lanes if the register is wide. It uses the same pastel palette and style settings as timing diagrams. Hover one to save it as a standalone HTML, SVG or PNG file. [Register diagrams](register.md) has the format, and [`lore import-bitfield`](register.md#importing-a-wavedrom-register-diagram) turns a WaveDrom register diagram into one.

## Block diagrams and state machines

A `block` code block draws boxes joined by arrows, and a `state` code block draws states and the transitions between them. You list the boxes and write the arrows as lines like `CPU <-> Bus: AXI`; Lore lays them out, with frames for subsystems and composite states. They share the pastel palette, can be saved as HTML, SVG or PNG, and are drawn alongside Mermaid, which still works. The **Block** and **State** buttons insert an example. See [Block diagrams and state machines](graphs.md).

## Logic diagrams

A `logic` code block draws a digital circuit: gates, multiplexers, registers, memories, an ALU, inputs and outputs, ports, generic blocks and module frames, with the wires between them. You list the parts and write the wires as lines like `a -> g1.a`; Lore draws the symbols, places them with the signals running left to right, and routes the wires. It is made for small and medium schematics. The **Logic** button inserts an example. See [Logic diagrams](logic.md).

## Memory maps

A `memory` code block draws an address space as a column of regions with their addresses, sizes and types, and marks the unmapped space between them. Hover one to save it as standalone HTML or SVG. The **Memory** button inserts an example. See [Memory maps](memory.md).

## Register maps

A `regmap` code block lists the registers of a block as a table (address, name, reset, access, description) and draws a diagram and a field table for each register that has fields. It is made of ordinary tables, so it prints and can be copied. The **Reg map** button inserts an example. See [Register maps](regmap.md).

## Several repositories

The folder icon beside the repo name opens the repository panel.

| Where it comes from | Lasts |
|---|---|
| The folder you ran `lore` in | That run |
| `--repo <dir>` or **Open a folder for now** in the panel | Until you quit, unless you choose **Keep** |
| Repos you kept, and a workspace folder | Until you remove them |
| The team list (see [team setup](team-setup.md)) | Always shown. A repo you have not cloned appears as “Not cloned”, with the `git clone` command to copy |

A **workspace** is a folder such as `~/work/docs`. Every git repo cloned directly inside it shows up automatically.

Give a repo a stable name by adding a `.lore.yaml` at its root:

```yaml
id: platform-docs
paths: ["docs/**"]       # optional: only show these
```

The id is what other documents use to link in: `[the API](repo://platform-docs/guide/api.md#errors)`. It also goes in the PDF's audit line. Without one the folder name is used, which can differ from machine to machine.

## Themes

The palette icon opens the theme panel. Pick a built-in theme, or copy one and change its colours, fonts and spacing with a live preview. A contrast check warns about text that is hard to read. Your themes are saved in your own settings folder and can be exported as files to share.

A theme belongs to you, not to a document, so a repo cannot force its look on anyone. To try one for a single run: `lore --theme modern-light`.

Themes change the screen only. PDFs never use them.

## PDFs

Click **PDF** or run `lore export guide/api.md`. The result has a cover page, contents with page numbers, running header and footer, bookmarks and a tagged structure for screen readers, always in the same style.

Every page carries a footer line, and the PDF's properties hold the same facts:

```
platform-docs · guide/api.md · main · v2.1 · 3f9a1c2e7b4d
```

That is the repo, the file, the branch, the tag if the commit has exactly one, and the first 12 characters of the commit. To find the source of a PDF later, run `git show <commit>:<file>` in that repo.

**DRAFT.** If the document, or any file it used (an include, an image), differs from the commit, the PDF is marked DRAFT: a large watermark across each page, and the cover and footer say so. That covers edited, staged, untracked and ignored files. Changes elsewhere in the repo do not count. In the app, a DRAFT PDF is still made, with a note saying why; `lore export --strict` refuses instead. If you have unsaved edits in the editor, the app offers to save first, because a PDF is made from the saved file.

Notes:

- The folder must be a git repository, otherwise the PDF could not be traced to its source.
- HTML documents keep their own styling and get the footer and metadata, but no cover or contents. If they name fonts that are not bundled, the export warns that the result can differ by machine.
- The PDF is written to your browser's downloads, or, for `lore export`, to `-o <file>` or the folder you ran it from. Never next to the source.
- A hash from a commit you have not pushed can only be looked up on your machine. For a PDF that leaves the team, export from a tagged commit in the shared repo.

## Checking documents

`lore check` renders every document in the repo and reports what would show up broken:

```
platform-docs: 23 documents
  guide/api.md:14  error  Not found: guide/old-name.md
  guide/api.md:31  error  No heading or anchor "retries" in guide/limits.md
  guide/setup.adoc  error  Include not resolved (not a readable file): parts/db.adoc
  README.md:26  warning  Remote image is not loaded: https://example.com/badge.png

3 errors, 1 warning in 23 documents
```

It looks for links to documents and files that do not exist, links to headings that do not exist (in the same document or another), missing images, AsciiDoc includes that cannot be read, `repo://` links to repos that are not open, and Asciidoctor's own warnings. Remote images and repos that are not open are warnings.

```sh
lore check                  # the repo you are in
lore check ~/work/other     # another folder
lore check --repo ../a      # add more repos to check
lore check --strict         # warnings fail too
lore check --json           # machine-readable
```

The exit status is 0 when clean, 1 when problems were found and 2 for a usage mistake, so it works in a pre-push hook or a CI job.

## Problems

- **“Session ended”** means the page has no valid cookie. Run `lore` again and use the new link.
- **“This link has already been used”**: the link works once. Run `lore` again.
- **PDF fails to start in a container.** Chrome will not run as root. Set `LORE_NO_SANDBOX=1`.
- **Anything else:** `lore doctor`. Besides the install, it lists the repos that are open and warns about any without a `.lore.yaml` id or that are not git repositories.

## Where your settings live

`~/.config/lore/` (`%APPDATA%\lore` on Windows) holds `config.yaml` (chosen theme, kept repos, workspace) and `themes/`. These are the only files the app writes outside the documents you save. Delete the folder to reset everything.

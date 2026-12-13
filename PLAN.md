# Lore: Implementation Plan

Revision 2. A local-first tool, kept in its own git repo, for viewing, authoring and exporting technical documentation (Markdown, AsciiDoc, HTML) held in any number of docs repos.

The tool is called Lore and its command is `lore`.

## 1. Approach

Build a **local Node.js/TypeScript web app**. Each user clones the tool repo once and runs an install script, which puts a `lore` command on their PATH. Running it starts a server bound to `127.0.0.1` and opens the UI in their browser.

```
cd ~/work/platform-docs
lore                          # open this repo, plus configured repos
lore --repo ../other-docs     # add a repo for this session only
lore export guide.adoc -o guide.pdf
lore check                    # broken links and includes
lore doctor                   # verify prerequisites and install
```

**Distribution:** docs repos contain documentation only, plus an optional small `.lore.yaml`. The tool's history stays out of them. Updating is `git pull` in the tool repo followed by the install script.

**Git model:** the tool never changes a repo or touches the network through git. Users clone, fetch, switch branches, commit and push themselves. The tool reads the files on disk, so it shows whatever the user has checked out.

**Prerequisites:** Git and a current Node.js LTS. The installer fetches everything else.

| Option | Verdict | Reason |
|---|---|---|
| **Local server + browser UI** | **Chosen** | Cross-platform, simple to develop, and shares one render path with PDF export. |
| Electron or Tauri | Rejected | Adds packaging and per-platform release work with little benefit, now that a pinned PDF engine is separate from the UI. |
| Static site generator | Rejected as the base | None covers mixed formats, per-user repos, authoring and PDF provenance together. |

## 2. Requirements as agreed

| Area | Decision |
|---|---|
| HTML docs | Shown as authored, in a sandbox with scripts off. Not themed or reflowed. |
| Markdown and AsciiDoc | Fully themed. Themes are easy for each author to change. |
| PDF style | One official style, with no option in the UI, CLI or config to change it. It changes only through a commit to the tool repo. |
| PDF metadata | Minimum needed for an audit trail: repo, path, commit hash, branch, tag, draft status. |
| Git operations | User's job. The tool only reads state. |
| Tool location | Its own repo. |
| Platforms | Linux first, with Windows 11 and macOS supported. |
| Formats | Mermaid and KaTeX. No interactive HTML. |
| Git hosting | Local only for now, GitLab expected later. Nothing may depend on a remote or CI. |
| PDF audience | Some go outside the company, so metadata must not expose names, emails or internal URLs. |

### Read-only git

PDF metadata and a status display can't work without reading git state, so "no git commands" is implemented as "no commands that change anything or use the network". The complete list:

| Purpose | Command |
|---|---|
| Find the repo root | `git rev-parse --show-toplevel` |
| Commit hash | `git rev-parse HEAD` |
| Branch | `git symbolic-ref --short HEAD` |
| Tags at this commit | `git tag --points-at HEAD` |
| Status display, draft detection | `git status --porcelain` |

These run with hooks and `core.fsmonitor` disabled, because a repo's local config can otherwise trigger code execution. A test asserts that no other git subcommand is ever called.

The UI shows branch, tag, and modified and untracked files. It offers no git actions.

## 3. PDF engine

**Why not the user's browser:** Chrome versions differ between machines, which is what causes output to vary.

| Engine | Same output everywhere | Mermaid | KaTeX | HTML as authored | Install | Verdict |
|---|---|---|---|---|---|---|
| **Pinned headless Chromium** | Very close | Yes | Yes | Yes | About 280 MB on disk, automatic | **Chosen** |
| Same, in a Docker/Podman image | Effectively identical | Yes | Yes | Yes | Needs a container runtime | Fallback |
| Typst | Yes | Needs a browser anyway | Needs LaTeX conversion | No | Small | Rejected |
| WeasyPrint | Good | Needs pre-rendering | Needs pre-rendering | Partly | Python and Pango, awkward on Windows | Rejected |
| Prince | Excellent | Needs pre-rendering | Needs pre-rendering | Yes | Paid licence | Rejected unless budget allows |

**Chosen design:** the installer downloads one exact `chrome-headless-shell` build, pinned in the tool repo, into the tool's own cache directory. It's used only for PDFs and doesn't depend on any installed browser. Upgrading the engine is a deliberate commit to the tool repo. Fonts are bundled, not taken from the OS.

Typst is the only option that is truly deterministic, but it can't render HTML as authored, and Mermaid still needs a browser. It would mean maintaining a second renderer as well.

**Expectation:** same engine and same fonts, so the same look and normally the same pagination, but not byte-identical files, because PDFs contain dates and IDs. Phase 0 found no layout difference between two Linux systems for Markdown and AsciiDoc. Windows 11 and macOS are still to be measured. If page breaks differ materially there, move to the container fallback.

**Limits:** Chrome for Testing builds aren't published for Linux on ARM. The download needs access to Google's storage host, or an internal mirror set through an installer option.

## 4. Other risks

**Untrusted content on a local server.** Docs from other repos are rendered by a server that can write files. Treat this as a first-phase requirement:

- Bind to `127.0.0.1` only, with a random session token and strict `Host`/`Origin` checks to block DNS rebinding.
- The printed login link works once and expires after 30 minutes unused. The browser then holds a separate session secret, so the link (visible to other users of a shared machine in the process list) can't be replayed. A snooper would have to use it before the real browser does, and the user would see "link already used".
- Sanitise Markdown and AsciiDoc output.
- Show HTML in a sandboxed iframe without `allow-same-origin` or scripts. Disable JavaScript when exporting HTML to PDF.
- Run Asciidoctor in `safe` mode with the base directory at the repo root, so `include::` is confined to the repo. Leave `allow-uri-read` off.
- Resolve symlinks and reject paths that escape the repo root.
- Never run code from a docs repo: no MDX, plugins or extensions. `.lore.yaml` can't set themes or PDF options.
- Block remote resources by default, in the UI and in PDFs. An HTML doc that depends on a remote stylesheet needs its host allowed in team config, or a local copy.
- Render Mermaid with `securityLevel: strict`.

**Dark themes hide some images.** Give transparent images a themeable light backing panel. Render Mermaid per target, so PDFs always get the light variant.

**Audit lookups need the commit to exist somewhere shared.** A hash from an unpushed commit can only be resolved on the author's machine. This matters most until GitLab is available. The tool can't check it without a remote, so it's a process rule: PDFs for release come from a tagged commit in the shared repo.

**No real-time collaboration.** Git is the collaboration model, and merge conflicts are resolved in git as usual.

## 5. Architecture

```
Browser UI (React, CodeMirror)
   │  HTTP and server-sent events, 127.0.0.1, session cookie
Local server (Node, Hono)
   ├─ Repo service      registry, file tree, read-only git state
   ├─ Render pipeline   Markdown and AsciiDoc → shared HTML tree → target output
   ├─ Theme service     resolves layered screen themes
   ├─ Search service    per-repo index, refreshed when a file's size or time changes
   ├─ Watcher           polls the open file and git state → event stream → UI refresh
   └─ PDF service       fixed style → pinned Chromium → metadata stamping
```

Markdown and AsciiDoc converge on one tree, so features work the same in both. HTML takes a separate, shorter path.

```
Markdown → unified/remark ─┐
                           ├→ HTML tree → sanitise → rewrite links and assets → TOC
AsciiDoc → Asciidoctor.js ─┘      → Shiki, KaTeX, Mermaid
                                        ├─ target: screen → user theme
                                        └─ target: pdf    → official style

HTML → link rewrite for local assets only → sandboxed iframe, or PDF with audit footer
```

There is no render cache: output depends on which linked files exist, so a content-hash key would go stale. Revisit it if rendering becomes slow.

| Concern | Choice |
|---|---|
| Language | TypeScript throughout |
| Server | Node LTS, Hono |
| Frontend | React, Vite |
| Editor | CodeMirror 6 |
| Markdown | unified (remark/rehype) with GFM |
| AsciiDoc | Asciidoctor.js |
| Code, maths, diagrams | Shiki, KaTeX, Mermaid |
| Search | MiniSearch |
| PDF | puppeteer-core with pinned `chrome-headless-shell`, native page-margin boxes, two-pass TOC, pdf-lib for metadata |
| Tests | Vitest, and puppeteer-core with the pinned engine for the browser checks |

**Tool repo layout:**

```
install.sh, install.ps1   installers
bin/                      lore launcher
config/team.yaml          team defaults
themes/                   screen themes, default "modern-dark"
pdf-style/                official PDF style
scripts/                  dev runner (npm run dev)
docs/                     user guide and team setup
spikes/                   Phase 0 samples and cross-platform comparison scripts
tests/                    unit, security and browser checks
src/{server,server/render,server/pdf,client,shared}/
                          fonts come from the @fontsource packages, not a folder here
```

### Installer

`install.sh` covers Linux and macOS, and `install.ps1` covers Windows 11. Both can be re-run safely, and updating uses the same command. They:

1. Check Git and Node versions, and print per-OS install instructions if either is missing.
2. Run `npm ci` and build the app.
3. Download the pinned PDF engine.
4. Link `lore` onto the PATH (`~/.local/bin`, or a user-level PATH entry on Windows).
5. Run `lore doctor` to confirm, including a test PDF export. On minimal Linux installs this may report missing engine libraries such as `libnss3`.

They don't install Node or Git themselves, because that needs admin rights and varies by machine. `lore` warns if the install is older than the tool repo's current commit.

## 6. Key designs

### Repos

All repos are local folders. Later tiers add to earlier ones.

| Tier | Stored in | Lifetime | Contains |
|---|---|---|---|
| Current | The directory `lore` is run from | That run | The enclosing git repo |
| Team | `config/team.yaml` in the tool repo | Committed | Repo IDs, clone URLs, default theme, PDF organisation details |
| User | `~/.config/lore/config.yaml` (`%APPDATA%` on Windows) | Persistent | Repo paths, a workspace folder to scan, personal theme |
| Session | `--repo` flag or the UI's "Temporary" option | In memory, until exit | Repo paths |

A team repo that isn't cloned locally appears as "Not cloned" with a `git clone` command to copy. The tool doesn't run it. Setting a workspace folder such as `~/work/docs` means any repo cloned there appears automatically. A session repo can be promoted to the user tier from the UI.

An optional `.lore.yaml` in a docs repo gives it a stable identity and scope:

```yaml
id: platform-docs
paths: ["docs/**"]
```

The ID is used for cross-repo links (`repo://platform-docs/guide.md`) and in PDF metadata. Without it, the tool falls back to the folder name, which can differ between machines. `lore doctor` and PDF export warn about this, because the audit trail relies on it.

```yaml
# config/team.yaml
theme:
  default: modern-dark
repos:
  - id: platform-docs
    url: git@gitlab.example.com:acme/platform-docs.git
pdf:
  organisation: Acme Ltd
  logo: assets/logo.svg
network:
  allowedHosts: []
```

### Theming (Markdown and AsciiDoc, on screen)

A theme is a small file of design tokens that become CSS custom properties: colours, typography, spacing, code, admonitions and tables, plus an optional `customCss` escape hatch. Syntax highlighting and Mermaid derive from the same tokens.

```
built-in modern-dark → team default → user theme → session override
```

Changing a theme takes no git or file editing: pick one in the UI, or adjust tokens with a live preview. A contrast check warns about unreadable combinations. Personal themes are saved in the user config directory and can be exported as files to share.

Themes belong to a person, not a document, so a doc can't impose its look on readers. Sanitised content renders in a Shadow DOM, which isolates styles and simplifies scroll sync.

### Live preview

The editor sends changes (debounced by about 150 ms) to the same pipeline used for viewing, so the preview matches final output. The preview's HTML is replaced rather than patched, and the scroll position is kept. Scroll sync uses `data-source-line` marks on Markdown blocks, and proportion for AsciiDoc, which has no line data in its output.

Saves from any external editor also refresh the editor and the viewer, through the change stream. Switching branches outside the tool refreshes the open doc and git status. If the open file changes on disk while it has unsaved edits, the user is prompted. Pasted images are saved in an `images` folder next to the document.

## 7. PDF export

**Official style:** clean light design, cover page, TOC with page numbers, running header and footer, page numbers, PDF bookmarks, tagged structure for accessibility, bundled fonts, A4.

**Fixed by construction:** the PDF path reads only the document, its repo's git state, `pdf-style/` and the `pdf:` block of team config. It never reads user config, screen themes or docs repo config. A test confirms that the same doc under different user themes gives the same output, ignoring timestamps.

**HTML documents** keep their authored styling, with JavaScript off. They get the audit footer and embedded metadata, but no cover or generated TOC. Fonts they name come from the machine, so their output can differ between systems. Export warns when that happens.

**Flow:**

1. Read git state.
2. Render for the `pdf` target.
3. Print in the pinned engine, with network access limited to local assets.
4. Stamp metadata with pdf-lib.
5. Write the file and report warnings, such as blocked resources.

### Audit metadata

Shown as a small footer line on every page, and embedded in the PDF's metadata fields:

```
platform-docs · docs/guide.adoc · main · v2.1 · 3f9a1c2e7b4d
```

| Field | Source | Notes |
|---|---|---|
| Repo | `.lore.yaml` ID | Name only, never a URL |
| Path | Relative to repo root | Needed to identify which document |
| Commit | `git rev-parse HEAD` | 12 characters in the footer, full hash embedded |
| Branch | `git symbolic-ref` | "detached" if none |
| Tag | `git tag --points-at HEAD` | Exact matches only, otherwise blank |
| Status | `git status --porcelain` | Clean or draft |

To trace a PDF back to its source: `git show <hash>:<path>` in the named repo.

| Situation | Behaviour |
|---|---|
| The doc, its includes or its images have uncommitted changes | DRAFT watermark, draft status recorded |
| Unsaved edits in the editor | Same, or prompt to save first |
| Untracked file | Same, because no commit contains it |
| Folder isn't a git repo | Export refused, because the source can't be identified |
| `lore export --strict` | Fails on any draft condition |

The draft marker is what keeps the trail truthful: without it, a PDF could carry a hash that doesn't match its content. Unrelated changes elsewhere in the repo don't trigger it, because the render knows exactly which files the doc used.

## 8. Implementation phases

Each phase ends with something usable. Sizes are relative.

**Phase 0: Spikes (S).** Linux complete, Windows 11 and macOS outstanding. See `spikes/phase0/FINDINGS.md`.
- Export the same sample docs on Linux, Windows 11 and macOS through pinned Chromium, then compare page counts and line breaks.
- Cover, TOC page numbers, running footer, bookmarks and tagging work together. Decided: native page-margin boxes and a two-pass TOC, not Paged.js.
- Prototype the installer on all three platforms.
- *Exit:* a sample doc containing Mermaid and KaTeX gives an acceptable PDF (done), and the cross-platform difference is measured (Linux only so far).

**Phase 1: Secure viewer (M).** Complete on Linux. Windows 11 and macOS are untested.
- Installer, `lore` command, `lore doctor`, server, session auth, file tree.
- Pipeline for all three formats, with `modern-dark`, TOC, deep links, Shiki, KaTeX, Mermaid.
- Read-only git status display. Security test fixtures.
- *Exit:* a team member installs the tool, runs `lore` in a docs repo and reads all three formats. Malicious fixtures have no effect.
- *Result:* met on Linux. `npm test` (124 unit and security tests), `npm run e2e` (33 browser checks) and a clean Debian container install all pass.

Decisions made while building it:
- **Includes:** Asciidoctor's own include handling is replaced. Its jail doesn't follow symlinks, and `base_dir` also changes where relative includes start. Our processor resolves real paths inside the repo, supports `lines=`, `tag=` and `tags=`, and caps depth at 8 and size at 1 MB. `indent=` is not supported.
- **Locked attributes:** `data-uri`, `allow-uri-read` and `source-highlighter` are locked off with `null`. Passing `false` does not lock them.
- **Two layers against script injection:** the sanitiser allow-list, plus a page CSP with no inline script. Math and highlighted code are generated after sanitising, by trusted code.
- **HTML documents** are served from a separate route with a capability token in the URL, a sandbox CSP and no cookie, because a sandboxed frame can't send the session cookie.
- **Only images and PDFs** are served as assets, and no file type besides documents, CSS and fonts is served to HTML frames.
- **No render cache yet.** Output depends on whether linked files exist, so a content-hash key would go stale. The Phase 5 watcher does not change this.
- **Known gaps:** relative links inside a standalone HTML page can only reach other HTML, CSS, fonts and images, so a link to a Markdown file shows an error (accepted). Asciidoctor's warnings are discarded, so `lore check` (Phase 6) will need a per-render logger.

**Phase 2: Theming (S).** Complete on Linux. Windows 11 and macOS are untested.
- Token schema, layered resolution, picker, live token editor, contrast check, image backing panel.
- *Exit:* a team default and a user theme both apply without touching any repo.
- *Result:* met on Linux. 164 unit and security tests and 55 browser checks pass, including a run that proves a docs repo is never changed by theming.

Decisions made while building it:
- **One token list** (`src/shared/theme.ts`) drives validation, the editor and the contrast report, and is shared by server and browser. Unknown tokens are refused, and every value is validated by type, because values become CSS.
- **Themes are files.** Built-in and team themes live in the tool repo's `themes/`; a person's own are `themes/<id>.json` in their settings folder, so they can be copied, shared or imported. A personal theme may `extends` another and store only what it changes, so it keeps following improvements to its parent.
- **Layers:** `--theme` (this run only) beats the person's saved choice, which beats `config/team.yaml`, which beats the built-in `modern-dark`. Choosing a theme in the app clears a `--theme` override.
- **The app now writes files**, but only theme settings, only in the person's own settings folder, and only for requests with the session cookie and a same-origin `Origin` header.
- **Custom CSS** is allowed (document content only, 20 KB, no `@import`, no `url()` except small data images). The page CSP also blocks remote loads, so it can't be used to phone home.
- **Light theme added** (`modern-light`) so light mode is exercised rather than assumed. Both built-in themes must meet 4.5:1 on every checked pair. The dark theme's code comments failed at 4.25:1 and were lightened.
- **Diagrams** bake colours into their SVG, so they are redrawn when the theme changes, after editing settles.
- **Not done:** per-document themes (themes belong to a person, not a document), and fonts beyond what is installed or bundled.

**Phase 3: Multi-repo (S).** Complete on Linux. Windows 11 and macOS are untested.
- All tiers, workspace scan, "Not cloned" hints, `.lore.yaml`, cross-repo links.
- *Exit:* team, personal and temporary repos all work, and temporary repos disappear on exit.
- *Result:* met on Linux. 190 unit and security tests and the browser checks pass, including a restart that keeps a saved repo and drops temporary ones.

Decisions made while building it:
- **Tiers:** `RepoRegistry` merges them in memory. The first tier to name a folder wins: the folder `lore` was run in, then `--repo` and UI-opened (temporary), then the person's saved repos and workspace. Team config holds no paths, only ids and clone URLs, so a team repo is "cloned" when any open repo's `.lore.yaml` id matches. That is why a stable id matters.
- **Workspace scan:** the immediate subfolders that have a `.git` entry, re-read on every repo listing, so a repo cloned later appears without a restart. Hidden folders and symlinks are not followed.
- **UI changes are the second write path.** The app now also writes `repos:` and `workspace:` in the person's `config.yaml`, still only there, still behind the session cookie and same-origin check. All writes go through one queue in `UserConfigStore.update` so a theme change can't erase repo settings. Keep promotes a temporary repo; Forget removes a saved one. The current folder and workspace repos can't be removed from the UI.
- **`.lore.yaml` is untrusted input.** Only `id` and `paths` are read, both validated, with YAML aliases off. `paths` limits what the tree shows (`*`, `**`, `?` and plain folder names; no braces). It is not an access boundary: links and the API can still open any document in the repo.
- **Cross-repo links:** `repo://<id>/<path>#fragment`, for documents only, in Markdown and AsciiDoc. The id must be an open repo; an uncloned team repo gives a disabled link that says what to clone. Images can't use `repo://`.
- **Clone URLs** are shown as `git clone <url>` for the person to copy, so the team file only accepts `https://`, `ssh://`, `git://` or `user@host:path` forms with no spaces, quotes or shell characters.
- **Running `lore` bare** from a folder that isn't a git repo skips that folder when the person has saved repos or a workspace, instead of walking their home folder.
- **Not done:** promoting a temporary repo's folder to the team tier. That is a commit to `config/team.yaml`, and the tool cannot offer the entry because it never reads a repo's remote URL. (The `lore doctor` check for repos without an id came after 0.1.0; see Follow-ups.)

**Phase 4: PDF export (M).** Complete on Linux. Windows 11 and macOS are untested.
- Official style, audit metadata, draft handling, HTML path, non-bundled font warning, UI button, `lore export`.
- Tests covering text, metadata, visual snapshots and independence from user themes.
- *Exit:* any accessible document exports correctly, for every case in section 7.
- *Result:* met on Linux. 228 unit and security tests (38 of them print real PDFs) and the browser checks pass. An export takes about 2 to 3 seconds.

Decisions made while building it:
- **One pipeline.** PDFs use the same render pipeline as the screen, with a `pdf` target (`RenderContext.target`), so the two can't drift. In PDF mode links to other documents become plain text, images load from a local route, and `repo://` links are not followed. The spike's own renderer is gone, and so is `pagedjs`.
- **Exact draft detection.** The render records every include and image it reads (`ctx.files`). Those files plus the document are checked with `git status --porcelain --ignored`, so modified, staged, untracked and ignored files all mark the PDF DRAFT, and unrelated changes don't. The page can only load files the render listed, so the check can't miss one. For HTML documents, files are known only after the page loads, so the page loads, then the draft mark and footer are added, then it prints. The spike got this wrong: it decided the watermark before it knew which files the page used.
- **A DRAFT PDF still exports** from the UI, with a banner saying why. `--strict` refuses. The footer line and cover also say DRAFT.
- **PDF code never sees screen settings.** `src/server/pdf/` imports nothing from themes, user config or repo config, and a test fails if it starts to. The only inputs are the document, its git state, `pdf-style/`, and the `pdf:` block of `config/team.yaml` (organisation, and a logo that must be an SVG, PNG or JPEG inside the tool folder). The repo name comes from `.lore.yaml`, falling back to the folder name with a warning.
- **Untrusted text inside CSS.** Titles, file names and branch names are printed in the page margins through CSS strings inside a `<style>` element, so `<`, `>`, `&`, quotes and backslashes are escaped. A test covers a title containing `</style><script>`.
- **No network and no escape.** The engine can reach only its own bundled fonts, KaTeX, Mermaid and `pdf-style/`, plus files in the document's repo (through `resolveSafe`, so `../` and symlinks out of the repo fail). Anything else is blocked and reported. HTML documents run with JavaScript off.
- **HTML font warning.** After loading, the engine is asked which fonts each element really used. Fonts that are neither bundled nor loaded from the repo are reported, because they vary by machine.
- **Output location.** The PDF goes to the browser's download, or for `lore export` to `-o` or the current folder, never next to the source. A warning is printed if the target is inside the repo. Exports run one at a time, because each starts a browser.
- **Layout reference.** `tests/golden/` holds the text and position of every item in the sample docs' PDFs, captured on Linux. A layout change fails the test until it is regenerated (`UPDATE_GOLDEN=1`). Positions are compared to within 0.6 pt. These are text-layout snapshots, not pixel images, because pixel comparison would be brittle across font rasterisers.
- **Not done:** Windows 11 and macOS runs, which `spikes/phase0/fingerprint.mjs` now does through `lore export`. (The editor's "unsaved edits" case was done in Phase 5: the PDF button offers to save first.)

**Phase 5: Authoring (M).**
- CodeMirror editor for Markdown and AsciiDoc, split live preview, scroll sync, watcher, save and conflict prompts, image paste.
- *Exit:* an author edits a doc with live preview, in the app or their own editor.
- *Result:* met on Linux. 252 unit and security tests and 92 browser checks pass. Windows 11 and macOS are untested.

Decisions made while building it:
- **First writes into a repo.** `src/server/write.ts` is the only code that writes there, and only two ways: replace the text of an existing Markdown or AsciiDoc file, or add a new image. Standalone HTML is shown, not edited. The tool still runs no git command that changes anything, so the person commits as before. A test fails if any other file imports a writing function from `node:fs`.
- **Conflicts by content hash.** The editor sends the hash of the version it started from. A mismatch refuses the save with 409 and returns the disk text, and the person chooses: keep mine, use the disk version, or keep editing. Saves write a sibling temporary file and rename it over the original, one at a time per file, and keep the file's mode. Symlinked documents are replaced at their target.
- **Live preview** posts the unsaved text to `/api/preview`, which uses the normal pipeline (so sanitising and include confinement apply) about 150 ms after typing stops. The DOM is replaced rather than patched with morphdom, and the scroll position is kept. That has been enough so far.
- **Scroll sync** uses `data-source-line` on top-level Markdown blocks, added after sanitising. AsciiDoc has no line data in its HTML, so its two panes follow each other by proportion. Asciidoctor's sourcemap was not used.
- **Watcher** is a server-sent stream that polls the open file's content hash every second and git state every three, not `fs.watch` and not a WebSocket: it behaves the same on every platform, and the browser reconnects by itself. A change with no unsaved edits reloads; with unsaved edits the person is asked. The viewer refreshes the same way.
- **Image paste** goes in `images/` beside the document, with a safe unique name, and never replaces a file. The type comes from the bytes (PNG, JPEG, GIF, WebP; SVG is refused). The assets folder is not configurable yet.
- **PDF with unsaved edits** asks to save first, since a PDF is made from the file on disk.
- **Not done at the time:** a setting for the images folder, syntax highlighting for AsciiDoc in the editor, creating or renaming files, and Windows 11 and macOS runs. All but the last came after 0.1.0; see Follow-ups.

**Phase 6: Search and release (S).**
- Search index and UI, `lore check`, user and contributor docs, first tagged release.
- *Exit:* the team uses it day to day.
- *Result:* search, `lore check`, the docs and the 0.1.0 changelog are done and tested on Linux. The tag and the day-to-day use are not: they depend on the team, and on Windows 11 and macOS being tried.

Decisions made while building it:
- **Search** is MiniSearch with one index per repo folder, built on first use. The plan said "cached by content hash"; a file is instead re-read when its size or modified time changes, which needs no read of unchanged files. The scan runs at most every 2 seconds. One entry per document, with title, headings, text and path weighted in that order, every word required, prefixes allowed, and typos forgiven in longer words. Text is extracted by pattern from the source, not by rendering, so it is fast and never runs a document's code. Search covers exactly the files the sidebar lists.
- **`lore check` reuses the render pipeline** rather than a second parser, so it agrees with what the viewer shows. The render code reports problems into an optional `ctx.problems` (with source lines for Markdown), and anchor links are checked after every document is rendered. Asciidoctor's own warnings are collected with a per-render `MemoryLogger`, swapped in only for the length of one check render. Errors: missing files, images, includes, anchors. Warnings: remote images, repos that are not open or not cloned, Asciidoctor warnings. Exit 0, 1 or 2; `--strict` fails on warnings; `--json`.
- **Anchors** are the `id` and `name` attributes in the rendered HTML, so headings and explicit anchors both count. A target in a repo that is not part of the run is skipped, not reported.
- **The tool's own docs are checked** by a test, and `.lore.yaml` scopes them (`README.md`, `CONTRIBUTING.md`, `CHANGELOG.md`, `PLAN.md`, `docs/`).
- **Not done at the time:** searching inside a section (results opened the document, not a heading) and the `lore doctor` check for repos without an id. Both came after 0.1.0; see Follow-ups. `v0.1.0` is tagged.

**Follow-ups after 0.1.0** (everything that did not need a remote or another platform):
- **`lore doctor` reports on the open repos**, after its install checks: warnings for a repo with no `.lore.yaml` id (saying what to add and where) and for one that is not a git repository, a note for a team repo that is not cloned, and anything the registry itself found. These are warnings, so they never fail the command. It deliberately does not run `lore check`: doctor is about the install, and a link check can be slow across a large workspace.
- **Search opens at the section.** For each result the server finds the last heading before the first match, as plain text. The client maps that text to a heading id on the loaded document, so it does not depend on how Markdown and AsciiDoc make ids.
- **The images folder is a setting.** It is personal (the settings file), because a docs repo may not set options. A plain name is relative to the document; a leading `/` counts from the repo root, so a shared `/assets/images` works. `parseImageFolder` refuses `..`, `.git`, backslashes, drive letters and odd characters, and the folder is still checked step by step against symlinks.
- **AsciiDoc is coloured in the editor** by a small line-based stream parser (`src/client/asciidoc.ts`). It only colours; the server decides what a document means.
- **New documents and renaming.** `createDocument` opens the file exclusively, so it cannot replace anything, and allows only `.md` and `.adoc`. `renameDocument` keeps the extension, refuses a symlink, and claims the new name with a hard link before removing the old one, so it cannot silently replace a file either; it falls back to a checked rename only where the disk cannot link. Both validate names (no `..`, hidden, build-folder, Windows-reserved or odd names), check folders step by step, and refuse paths outside the repo's `.lore.yaml` `paths`, which could not be opened afterwards. Links in other documents are not rewritten, and the UI says to run `lore check`. A new document opens straight in the editor.
- **Not done:** delete (removing a file stays with git or the file manager), rewriting links when a document is renamed, and promoting a temporary repo to the team tier.

**Later, once GitLab is available:**
- CI for tests on all platforms.
- Official PDF export on tags, from one pinned environment. This gives the most consistent output and resolves the unpushed-commit risk for release PDFs.
- Clone URLs in team config.
- CODEOWNERS on `pdf-style/`.

**Optional later:** static site output, multi-document "book" PDFs, PDF signing.

## 9. Testing

| Layer | Approach |
|---|---|
| Pipeline | Vitest snapshots per format, covering edge cases |
| Security | XSS payloads, `include::` traversal, symlink escapes, forged `Origin`/`Host`, hostile repo config |
| Config | Precedence across tiers, and that no tier affects PDFs |
| Git | Generated repos: clean, dirty, detached, tagged, multi-tagged, no remote, not a repo. Allowlist check on git subcommands. |
| PDF | Extracted text, metadata assertions, visual snapshots |
| Cross-platform | Golden PDFs compared between OSes. Run manually until CI exists, with Linux as the reference. |
| End to end | Playwright flows, Linux first |
| Installer | Clean-machine runs on all three platforms, plus re-run and update |

## 10. Confirmed decisions

| Question | Decision |
|---|---|
| Does "HTML as is" also apply to PDFs? | Yes: authored styling plus audit footer, with no cover or generated TOC |
| Is read-only git acceptable? | Yes: the five commands in section 2 |
| Include document path and draft status in PDF metadata? | Yes |
| How do team members get the repos before GitLab? | A shared bare repo over SSH or a network share, or `git bundle` files. Release PDFs come from a tagged commit in the shared repo. |

The tool repo's name and location are still to be decided.

## 11. Editor integration: `lore lsp`

People who write in Neovim (and later other editors) want lore's preview and help without leaving their editor. The editor stays in charge of the text and saving; lore renders and advises. The Neovim side is a separate plugin, `darcsix-systems/lore.nvim`, whose ADR 0002 records the choice from that side.

### Decision

`lore lsp` is a language server on standard input and output. The editor sends the text of every open Markdown and AsciiDoc buffer, unsaved edits included, through the protocol's normal `didOpen`/`didChange`, and lore renders it through the same pipeline as the viewer. Nothing new listens on the network until the person asks for a preview.

| Considered | Outcome |
|---|---|
| Re-implement rendering in each editor | Rejected: a second renderer drifts from the PDF, and Lua has no AsciiDoc, Shiki, KaTeX or Mermaid. |
| Editor calls the existing HTTP API with a long-lived token | Rejected: it would weaken the one-time link and the origin checks on purpose, and the API only sees saved files. |
| Language server over stdio | Chosen: the pipe belongs to the editor that started lore, so there is no new secret to protect, and completion, diagnostics and rename map onto standard protocol features. |

### How the preview works

1. The editor starts `lore lsp`. Its workspace folders, and the git repo or folder of each document opened, are added to the registry as session repos.
2. `workspace/executeCommand` `lore.openPreview` starts the usual app on `127.0.0.1` with a free port (once per server) and returns a fresh one-time link that leads to `/follow`. The editor opens it. Each call makes a new link; every link still works once and expires after 30 minutes unused.
3. The `/follow` page shows the document the editor is on. The server tells it through `/api/follow/events` (server-sent events) which document that is, its version and the cursor line; the page asks `/api/follow/doc` for the rendering when the version moves on, one request at a time, so typing faster than rendering skips versions instead of queueing them.
4. Which document is "on" is the last one changed or reported by the `lore/cursor` notification (`{ textDocument: { uri }, line }`, line counted from 0), or the first opened if neither has happened. The page scrolls so the cursor line is in view, with the same `data-source-line` marks as the editor's preview (proportion for AsciiDoc).
5. When the editor closes the pipe, the server stops and the page says the editor has gone.

Links in the follow page open the normal viewer. The follow routes only read; lore still never writes a file the editor sends it, because saving is the editor's job.

### Protocol and versions

The plugin and lore ship from different repos, so lore reports `capabilities.experimental.lore.protocolVersion` (an integer) in its `initialize` result. It goes up when a lore-specific command or notification changes in a way an older plugin would misread; the plugin states the versions it understands and refuses others with a message naming both. Standard protocol features need no version.

| Version | Adds |
|---|---|
| 1 | Full-text sync, `lore.openPreview`, `lore/cursor` |

Later versions add, in this order: completion, snippets and diagnostics in diagram blocks (from the same `vocab.ts` and parsers as the browser editor); `lore check` problems as diagnostics; `lore.exportPdf`, `lore.search` and `lore.saveImage` commands (through `write.ts`, with its rules); rename with link updates (`planRelinks` and `applyRelinks`).

### Rules

- Standard output carries the protocol only. Logs go to standard error.
- The language server is implemented in lore without a library: framing is a `Content-Length` header and JSON, which is small enough to own and test, and adds nothing to the third-party list.
- Only `file:` URIs of documents lore would show are accepted; anything else is ignored. Paths go through `resolveSafe` as everywhere else.
- Text from the editor is untrusted like any document, and is sanitised by the same pipeline.

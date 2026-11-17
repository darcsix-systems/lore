# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

Lore is a local-first app for viewing, authoring and exporting Markdown, AsciiDoc and HTML docs held in other git repos. `PLAN.md` is the design and phase plan. Phase 0 results are in `spikes/phase0/FINDINGS.md`.

All phases exist: the PDF spike (`spikes/phase0/`, now only samples and the cross-platform comparison scripts), the secure viewer, theming, multi-repo, PDF export, authoring, and search with `lore check`. The first release is 0.1.0 (`CHANGELOG.md`); user and contributor docs are `README.md`, `docs/` and `CONTRIBUTING.md`.

## Commands

```
./install.sh                    # install or update: npm ci, build, PDF engine, link `lore` into ~/.local/bin
npm run build                   # esbuild (server) + vite (client) into dist/
npm test                        # vitest: unit and security tests
npm run e2e                     # browser checks against a copy of tests/fixtures/sample-docs (needs a build)
npm run typecheck
npm run dev [-- <lore args>]       # server rebuilds and restarts on change; client on Vite with hot reload (see below)
npx vitest run tests/render.test.ts -t "includes"     # one file or test
node bin/lore.mjs [dir] [--repo <dir>]... [--port n] [--theme id] [--no-open]   # the viewer
node bin/lore.mjs doctor
node bin/lore.mjs export <file> [-o out.pdf] [--strict]            # PDF export (the same code as the app's PDF button)
node bin/lore.mjs check [dir] [--repo <dir>]... [--json] [--strict]   # broken links, anchors, images, includes (exit 1 on errors)
```

`npm run dev` (`scripts/dev.mjs`) runs the server from `dist/server` on port 3000 and Vite on 5173, and prints the login link to open (it goes through Vite). Arguments after `--` go to `lore`. `LORE_DEV_PORT` and `LORE_DEV_VITE_PORT` change the ports. Vite's proxy (`vite.config.ts`) rewrites `Host`, and rewrites `Origin` only when it is Vite's own, so the server's checks still refuse a forged one. The dev run sets `LORE_DEV_TOKEN` and `LORE_DEV_SESSION` (both 32+ characters) so a restart doesn't sign the browser out; `cli.ts` honours them only when both are given. The page is served by Vite in dev, so the app's CSP is not applied there: check CSP-sensitive changes with `npm run build && npm run e2e`.

`LORE_BIN_DIR` changes where `lore` is linked. `LORE_CONFIG_DIR` and `LORE_TEAM_FILE` point the app at other settings and team-default files (used by tests). `LORE_NO_SANDBOX=1` is needed to run the PDF engine as root (containers).

## Architecture

- `src/server/app.ts` is the Hono app: host/origin guard, single-use login link exchanged for a session cookie, read-only JSON API under `/api`, sandboxed HTML under `/raw/<capability>/`, and the built client for everything else (`/view/*` is a client route whatever its extension). `cli.ts` starts it on 127.0.0.1; `args.ts` parses arguments.
- `src/server/render/` is the pipeline. Markdown (remark) and AsciiDoc (Asciidoctor.js, with our own include processor) both become hast, go through `sanitize.ts`, then trusted steps: heading ids, link and image rewriting (`links.ts`), KaTeX, Shiki, Mermaid marking. Order matters: nothing that emits markup may run before `rehype-sanitize`.
- `src/server/repos.ts` holds `RepoRegistry`: current, temporary (`--repo` or the UI), saved and workspace repos, and team repos with no local copy ("Not cloned"). `team.ts` reads the team repo list. `repo://<id>/<path>` links resolve in `render/links.ts` through `ctx.repos`.
- `src/server/pdf/` makes PDFs: `export.ts` (render, print through the pinned engine in two passes for the contents numbers, stamp metadata), `provenance.ts` (read-only git facts and the draft check), `page.ts` (the HTML template), `engine.ts`, `team.ts` (the `pdf:` block). It reuses the render pipeline with `target: 'pdf'`. `exportCli.ts` is `lore export`; it is a second esbuild entry.
- Authoring: `src/server/write.ts` is the only code that writes into a docs repo (`saveDocument`, `saveImage`, `createDocument`, `renameDocument`). The routes are `/api/source` (read, save), `/api/preview` (render unsaved text), `/api/image` (paste), `/api/files` (create), `/api/rename`, `/api/settings/images` and `/api/events` (a server-sent stream that polls the open file and git state). The client side is `Editor.tsx` (CodeMirror 6, with `asciidoc.ts`, a small stream parser for AsciiDoc colours), `EditPane.tsx` (split view, save, conflicts, image paste and folder), `PathPrompt.tsx` (new and rename) and `scrollSync.ts`.
- Search: `src/server/search.ts` (`SearchService`, MiniSearch) keeps one index per repo folder. It lists files with `buildTree` and reads them through `resolveSafe`, so it sees exactly what the sidebar shows. A file is re-read only when its size or modified time changes, and the scan is repeated at most every 2 seconds. Text extraction is by pattern, never by rendering. `/api/search` returns plain-text snippets; the client marks matches by splitting text, never with HTML. UI: `SearchPanel.tsx`.
- `lore check`: `src/server/check.ts` renders every document with `ctx.problems`, `ctx.refs` and `ctx.lineNumbers` set; the render code reports into them (`report` in `render/links.ts`, the include processor and a per-render Asciidoctor `MemoryLogger` in `render/asciidoc.ts`), and anchors are checked after all documents are rendered. It is a third esbuild entry (`checkCli.ts`). Normal rendering leaves those fields unset and pays nothing. Anything new that can be broken in a document should report a `CheckProblem`.
- Timelines: a `timeline` code block is YAML, drawn in `src/server/render/timeline/` (`dates.ts` calendar arithmetic in whole UTC days, `spec.ts` parse and validate, `layout.ts` geometry, `svg.ts` builds a hast tree, `standalone.ts` the HTML and SVG files). `highlight.ts` swaps the block for the drawing, which is a trusted step after `rehype-sanitize`; every piece of author text goes in as a text node or attribute value of a hast element, never into a string of markup. `drawBlock` in `render/timeline/index.ts` is the only place that sets a drawing's number and fills `ctx.timelines`, so the two cannot drift apart. Each drawing gets `data-timeline="<n>"` (counting from 0, in document order) and `data-timeline-key` (a hash of its source); `ctx.timelines` collects `{source, id, title, key, error?}` in the same order, which is how `timelines.ts` finds one to export (it renders the document, so includes work, and it uses what the render already worked out). The app sends the key back and a mismatch is a 409, so a changed file never exports the wrong timeline; the command line sends none. The ids inside a drawing include `<n>`, so a repeated block does not share ids with its twin. The styles are `src/shared/timelineCss.ts`: they read only `--tl-*` variables, which `content.css` maps from `--t-*`, `pdf/page.ts` sets to fixed print values, and the standalone files set to light or dark. Anything new that can be wrong in a timeline throws `TimelineError`, which the document shows and `lore check` reports.
- `src/server/paths.ts` (`resolveSafe`) is the only way to turn a user-supplied path into a file. It follows symlinks and rejects anything outside the repo or inside `.git`.
- `src/server/git.ts` is the only place git runs; see the rules below.
- `src/client/` is React. Documents render into a shadow root (`DocView.tsx`) using `content.css`; app styles are `app.css`. Both read `--t-*` CSS variables built from `themes/*.json` tokens (`/api/theme`).
- Theming: a theme is a set of design tokens (`TOKENS` in `src/shared/theme.ts` is the single list; the editor, validation and contrast report are all driven by it). `src/server/themes.ts` resolves layers: built-in tokens, then `extends`, then the theme itself; the chosen theme comes from `--theme` (session), else the person's choice, else `config/team.yaml`, else `modern-dark`. Themes only ever affect screen output; PDF styling must not read them.
- `src/server/userconfig.ts` writes only inside the person's config folder (`~/.config/lore`, `%APPDATA%\lore` on Windows): `config.yaml` (theme, saved repos, workspace, image folder) and `themes/<id>.json`. Change settings with `UserConfigStore.update`, never read-then-`write`, so concurrent changes don't overwrite each other.
- `src/shared/` holds the types and pure code both sides use (`api.ts`, `theme.ts`).

## Rules that aren't obvious

- Timeline drawings never paint a background, and the standalone HTML must not declare `color-scheme` (it would make a framed page opaque). Standalone SVG is XML, which is stricter than HTML: no `<` in attribute values, no `]]>`, no control characters; a test checks with `xmllint` when it is installed. The SVG file has no `var()`, `oklch()` or `rgba()`: other readers (Inkscape drops an `rgba()` stroke, converters ignore `var()`) don't know them, so `timelineCssFor` writes the colours out, the palette is hex, and translucent lines are a solid colour plus `stroke-opacity` (the `--tl-grid-a` variables). Check an SVG change with `rsvg-convert` or Inkscape, not only a browser. `todayDay` is the local calendar date. The export strip (`client/timelineTools.ts`) is added by the app and is never in a saved file.
- The tool only reads git state. The allowed commands are in `ALLOWED` in `src/server/git.ts` and `PLAN.md` section 2; a test enforces it. Never add one that changes a repo or uses the network.
- The PDF style lives in `pdf-style/` and must never gain a UI, CLI or config override. Nothing in `src/server/pdf/` may import themes, user config or repo config (a test checks), and `pdf-style/official.css` must not use `--t-*` variables.
- Text that lands in PDF page margins goes through `cssString` in `pdf/page.ts`, because it sits inside a `<style>` element and comes from untrusted documents.
- A PDF is DRAFT when the document or any file it used differs from the commit, including untracked and ignored files. Anything new the render reads must be added to `ctx.files`, or the check will miss it.
- Docs repos are untrusted: never run their code, and don't let them set themes or PDF options. `.lore.yaml` may only supply `id` and `paths`.
- Team clone URLs are only ever displayed as a command; the tool never runs `git clone`.
- The only writes are theme and repo settings in the person's own config folder (`userconfig.ts`), and, from the editor, `write.ts` into a docs repo. `write.ts` may replace the text of an existing `.md` or `.adoc` file, add a new image, create a new `.md` or `.adoc` file, and rename or move an existing one; nothing else, and never delete. A test fails if another file imports a writing function from `node:fs`.
- A save must carry the hash of the version the editor started from; if the file differs, it is refused with 409 and nothing is written, unless the person chose to overwrite. Saves go to a temporary sibling file, then rename, and are serialised per file.
- New and renamed documents (`createDocument`, `renameDocument`): create uses an exclusive open, so it cannot replace anything, and only `.md` and `.adoc` are allowed. Rename keeps the extension, refuses a symlink source, and claims the new name with a hard link before removing the old one (falling back to a checked rename only where the disk cannot link), inside the same per-file lock as saves. Both validate names with `documentSegments` (no `..`, hidden, build-folder, reserved or odd names), check folders step by step so a symlink cannot lead out, and the routes refuse paths outside the repo's `.lore.yaml` `paths`. Links in other documents are not rewritten; the UI says to run `lore check`.
- The pasted-image folder is a personal setting (`imageFolder` in `config.yaml`), validated by `parseImageFolder` in `src/shared/imageFolder.ts`: a plain name is relative to the document, a leading `/` counts from the repo root, and `..`, `.git` and odd characters are refused. A docs repo cannot set it.
- Search results carry `heading`, the section holding the first match, as plain text; the client maps it to a heading id on the loaded document, so it does not depend on slug rules.
- Pasted images are identified by their bytes (PNG, JPEG, GIF, WebP; never SVG), get a sanitised unique name, never replace a file, and go in `images/` beside the document. Folders are checked step by step so a symlink can't lead out of the repo.
- The preview route renders through the same pipeline as viewing, so sanitising and include confinement apply. `sourceLines` adds `data-source-line` after sanitising, for scroll sync.
- Theme values become CSS, so every token is validated by type (`validateTokenValue`) on the server and in the editor; unknown tokens are refused, and custom CSS is limited (`validateCustomCss`).
- Serve nothing outside `resolveSafe`, and no file types beyond those in `src/server/kinds.ts`.
- The page CSP forbids inline script. Don't add inline `<script>` or `eval`-style code to the client.
- `@hono/node-server` must keep `overrideGlobalObjects: false`, or Shiki's WASM loader breaks.
- Asciidoctor attributes are locked off with `null`, not `false`.
- `yauzl` looks unused but is an optional peer dependency of `@puppeteer/browsers`, which needs it to unpack the PDF engine in `./install.sh`. Keep it.
- `engine.json` pins the PDF engine. PDF fonts must be static (not variable) and bundled.
- Node's type stripping is not used: avoid TypeScript parameter properties and enums so files stay loadable either way.

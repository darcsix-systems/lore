# Phase 0 findings

Status: Linux results are complete. **Windows 11 and macOS have not been run**, so the cross-platform exit criterion is still open.

Environment: Manjaro x86_64 with Node 26.10, and a clean `node:26-slim` (Debian) container with Node 26.13. Engine: `chrome-headless-shell` 157.0.8103.38, pinned in `engine.json`.

## Results

| Question | Result |
|---|---|
| Mermaid and KaTeX PDF from Markdown and AsciiDoc | Works. 9 pages, about 3 s each. |
| Cover, TOC page numbers, running header and footer | Works with native CSS page-margin boxes |
| Bookmarks and tagged PDF | Work, and both survive pdf-lib stamping |
| Audit metadata | Works: cover, footer on every page, custom PDF Info fields |
| HTML as authored | Works, with JavaScript off and the remote image blocked |
| Draft handling | Editing the doc adds the watermark, and `--strict` refuses. An unrelated doc in the same repo stays clean. |
| Non-repo, detached HEAD, missing `.docs.yaml` | Refused, recorded as "detached", and warned about, respectively |
| Clean install | `install.sh` followed by `docs doctor` works in the Debian container, and re-running it works |
| Same machine, repeat export | Text and positions identical. File hashes differ, because PDFs contain dates and IDs. |
| Manjaro vs Debian, Markdown and AsciiDoc | **Same pages and text, 0 of 687 text runs moved** |
| Manjaro vs Debian, HTML | **Differs**, because the doc's fonts resolve to different system fonts |

## Decisions

**TOC page numbers: two-pass, not Paged.js.** Both gave correct numbers, bookmarks and tagging. Two-pass prints once, reads each heading's page from the PDF's named destinations, then prints again and verifies that nothing moved. It costs about 1 s more per export. Paged.js adds a large dependency last published in October 2024, and native margin boxes already cover what it would otherwise be needed for.

**Fonts must be static, not variable.** Variable Inter came out as Type 3 fonts, which have poor text quality and gave PDF reader warnings. Static weights embed as normal TrueType.

**Every font must be set explicitly.** `pre` first used the system monospace font for its line height, which moved code blocks by 0.75 pt between systems. Setting it on `pre` as well as `code` removed the shift.

**All KaTeX packages must share one version.** `rehype-katex` pulled in an older KaTeX whose HTML didn't match the newer CSS, which broke inline maths. `overrides` in `package.json` now forces one version.

**`yauzl` is a dependency,** because the engine download otherwise needs `unzip` on the machine.

## Limits found

- **HTML PDFs depend on system fonts.** Markdown and AsciiDoc are unaffected because every font is bundled. An HTML doc naming `Georgia, serif` renders differently per machine. Phase 4 should warn when an HTML doc's PDF uses non-bundled fonts.
- **Engine size:** 278 MB on disk per install, more than the plan's estimate. `node_modules` is 370 MB, and should shrink once spike-only packages go.
- **Engine system libraries:** minimal Linux installs need libraries such as `libnss3`. `docs doctor` detects this, but its message is only "Code: 127", so Phase 1 should explain it.
- **Docker's default networking failed on this machine,** so the container test used `--network host`. Worth knowing if the container fallback is ever needed.

## Finishing the cross-platform check

On each Windows or macOS machine, from a copy of this repo:

```
./install.sh                                   # macOS
powershell -ExecutionPolicy Bypass -File install.ps1   # Windows
node spikes/phase0/fingerprint.mjs windows     # or macos
```

Copy `out/fingerprint/<name>.json` back to a Linux machine, then:

```
node spikes/phase0/fingerprint.mjs linux
node spikes/phase0/compare.mjs out/fingerprint/linux.json <name>.json
```

Pass: `sample.md` and `sample.adoc` show the same page count and no text differences. `sample.html` is expected to differ, so the final `RESULT` line can say it differs. If Markdown or AsciiDoc pagination differs, move to the container fallback described in `PLAN.md`.

`install.ps1` has never been run.

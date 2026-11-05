# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

docs-tool is a local-first app for viewing, authoring and exporting Markdown, AsciiDoc and HTML docs held in other git repos. `PLAN.md` is the design and phase plan. Phase 0 results are in `spikes/phase0/FINDINGS.md`.

Only Phase 0 exists so far. `spikes/phase0/` is throwaway code, not the production PDF service.

## Commands

```
./install.sh                                      # install or update; links docs to ~/.local/bin
node bin/docs.mjs doctor                          # check prerequisites and the PDF engine
node bin/docs.mjs export <file> [-o out.pdf] [--strict]
node spikes/phase0/fingerprint.mjs <name>         # export samples, record layout
node spikes/phase0/compare.mjs a.json b.json      # compare two machines' layouts
```

Set `DOCS_TOOL_BIN_DIR` to link somewhere else. Set `DOCS_NO_SANDBOX=1` when running as root in a container.

## Rules that aren't obvious

- The tool only reads git state. The allowed commands are listed in `PLAN.md` section 2; never add one that changes a repo or uses the network.
- The PDF style lives in `pdf-style/` and must never gain a UI, CLI or config override.
- Docs repos are untrusted: never run their code, and don't let them set themes or PDF options.
- `engine.json` pins the PDF engine. PDF fonts must be static (not variable) and bundled.

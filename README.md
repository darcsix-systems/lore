# Lore

A local-first app for reading, writing and exporting technical documentation. It opens Markdown, AsciiDoc and HTML documents that live in your own git repositories, shows them in a theme you choose, lets you edit them with a live preview, searches them, checks their links, and exports PDFs in one official style with an audit trail back to the commit.

Once installed, it runs on your machine and talks to nobody. The docs repos stay as they are: the tool reads files, saves the ones you edit, and never runs a git command that changes anything. You commit and push as usual.

## Install

You need Git and Node.js 22 or newer. Then, in a clone of this repository:

```sh
./install.sh          # Linux and macOS
.\install.ps1         # Windows (PowerShell)
```

The installer installs the dependencies, builds the app, downloads the pinned PDF engine, and links a `lore` command into `~/.local/bin`. It is safe to run again. Lore runs from the folder you cloned into, so clone where it should live (your home folder, or `/opt/lore` for everyone, with `--bin-dir /usr/local/bin`). `lore update` brings it up to date, `lore --version` says which version it is, `./uninstall.sh` removes it, and `lore doctor` checks that everything is in place. [Installing Lore](docs/installing.md) covers per-user, shared and offline installs.

> Linux is the reference platform. The build, unit tests and browser checks also run on macOS and Windows in CI (`.github/workflows/ci.yml`); PDF page layout has not been compared across them yet.

## Use

```sh
cd ~/work/platform-docs
lore                              # open this repo in your browser
lore ~/work/other-docs            # open a different folder
lore --repo ../other-docs         # add another repo for this session only
lore export guide/api.md          # make a PDF
lore export plan.md --timeline 1  # save one timeline diagram as an HTML page
lore export spec.md --timing 2    # save one diagram (timeline, timing, register, memory, block, state) as HTML, SVG or PNG
lore import-wavedrom wave.json    # turn a WaveDrom diagram into a timing block
lore import-bitfield regs.json    # turn a WaveDrom register diagram into a register block
lore check                        # find broken links, includes, images and anchors
lore lsp                          # language server for editors (started by the editor, e.g. lore.nvim)
```

`lore` prints a link and opens it. The link works once, for the first browser that opens it. Run `lore` again for a new one.

The [user guide](docs/user-guide.md) covers the app: reading, editing (in the browser or [your own editor](docs/user-guide.md#writing-in-your-own-editor)), search, themes, several repos, timelines, timing diagrams, register diagrams and maps, memory maps, block diagrams, state machines and PDFs. [Team setup](docs/team-setup.md) is for whoever looks after the shared configuration. [Contributing](CONTRIBUTING.md) is for people changing the tool itself.

## What it will not do

- Change a git repo. It reads branch, tag, commit and status, and nothing else.
- Run code from a docs repo, or let a docs repo choose themes or PDF settings.
- Use the network when it runs. Only the installer downloads anything, and the server listens on your own machine only.
- Let anyone restyle the PDF. It has one style, changed only by a commit to this repository.

[PLAN.md](PLAN.md) has the full design and the reasons behind it.

## Licence

Lore is licensed under the Apache License 2.0 (the file `LICENSE`). It uses open-source packages under their own licences, listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). To report a security problem, see [SECURITY.md](SECURITY.md); for how to take part, [CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md).

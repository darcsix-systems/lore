# Contributing

This is for people changing the tool itself. To use it, read the [user guide](docs/user-guide.md).

## Setting up

```sh
git clone <this repo> && cd lore
npm ci
npm run build                 # needed once; the browser tests and the lore command use dist/
```

For the PDF tests and `lore export` you also need the pinned PDF engine, which `./install.sh` fetches. In a container run with `LORE_NO_SANDBOX=1`.

## Everyday commands

```sh
npm run dev -- ~/work/some-docs   # server restarts on change, client hot-reloads
npm test                          # unit and security tests
npm run typecheck
npm run build && npm run e2e      # browser checks against a copy of tests/fixtures/sample-docs
npx vitest run tests/render.test.ts -t "includes"     # one file or test
```

`npm run dev` prints a link on port 5173. The page is served by Vite there, so the app's content security policy is not applied: check anything that touches it with the built app and `npm run e2e`.

## Where things are

[CLAUDE.md](CLAUDE.md) is the map of the code and lists the rules that are easy to break without noticing. [PLAN.md](PLAN.md) is the design, the reasons for it, and the decisions made in each phase. Read the rules before changing anything under `src/server`.

The short version:

| Area | Where |
|---|---|
| Server, routes, security checks | `src/server/app.ts`, `security.ts`, `paths.ts` |
| Markdown and AsciiDoc to HTML | `src/server/render/` |
| PDF | `src/server/pdf/`, `pdf-style/` |
| Everything that writes into a docs repo | `src/server/write.ts` and nowhere else |
| Search | `src/server/search.ts` |
| `lore check` | `src/server/check.ts`, `checkCli.ts` |
| Browser app | `src/client/` |

## Rules worth repeating

These are checked by tests, and a change that breaks one needs a change to the plan first, not a changed test.

- **Git is read-only.** The allowed subcommands are listed in `src/server/git.ts`. Do not add one that changes a repo or uses the network.
- **Docs repos are untrusted.** Never run their code. They cannot set themes or PDF options. Every path from a request goes through `resolveSafe`.
- **Sanitise first.** In the render pipeline nothing that emits markup may run before `rehype-sanitize`.
- **The PDF style is fixed.** No UI, CLI or config option may change it, and nothing under `src/server/pdf/` may read themes or user settings.
- **Writes are narrow.** The app writes only your settings folder, and, from the editor, an existing `.md` or `.adoc` file or a new image.
- **No inline script** in the client. The page's policy forbids it.

## Tests

Add a test with every change. Security-relevant behaviour (traversal, symlinks, forged origins, hostile content) belongs in `tests/security.test.ts` or `tests/authoring.test.ts`. A change to PDF layout fails the golden test in `tests/golden/` until you regenerate it with `UPDATE_GOLDEN=1` and look at the diff.

The tool's own documents are checked too: `lore check` on this repository must come back clean, and a test makes sure it does.

## Other platforms

Windows 11 and macOS are untested. `spikes/phase0/fingerprint.mjs` exports the sample documents so layouts can be compared across machines; if you can run it elsewhere, please do and report the difference.

## Releasing

Update [CHANGELOG.md](CHANGELOG.md), set `version` in `package.json`, run `npm test`, `npm run build && npm run e2e` and `lore check`, then tag the commit `vX.Y.Z` and push the tag. From 1.0.0 on, a pushed tag runs `.github/workflows/release.yml`: it checks the tag against `package.json`, runs the tests, makes `lore-X.Y.Z.tar.gz` and `.zip` with `scripts/release-archive.sh` (the source at the tag plus `THIRD_PARTY_LICENSES.txt`, with `SHA256SUMS`), installs from the archive, and publishes a GitHub release with the changelog section as its notes. Run the workflow by hand (**Actions**, **Release**, **Run workflow**) to try all of it except publishing. People with a clone update with `lore update`; people with an archive download the next one.

## Licence and conduct

Lore is under the Apache License 2.0 (the file `LICENSE`), and a contribution is licensed under it too (section 5 of the licence). Everyone taking part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md). To report a security problem, see [SECURITY.md](SECURITY.md), not an issue. After changing a dependency, run `node scripts/third-party.mjs` to update [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md); a test checks it, and refuses a licence we have not accepted.

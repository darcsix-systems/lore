# Team setup

This page is for whoever looks after the shared configuration. Everyone else can skip it: the tool works without any of it.

## Shared defaults: `config/team.yaml`

The file lives in this repository, so a change goes through review like any other.

```yaml
theme:
  default: modern-dark          # used until a person picks their own

repos:                          # repos everyone should have
  - id: platform-docs
    url: git@gitlab.example.com:acme/platform-docs.git

pdf:
  organisation: Acme Ltd        # printed on the cover
  logo: assets/logo.svg         # SVG, PNG or JPEG, inside this repository
```

**Repos.** A team repo counts as cloned when any open folder has a `.lore.yaml` with the same `id`. Otherwise the app lists it as “Not cloned” and shows `git clone <url>` for the person to copy. The tool never runs it. Only `https://`, `ssh://`, `git://` and `user@host:path` URLs are accepted, with no spaces, quotes or shell characters.

**Theme.** The order is: the built-in theme, the team default, the person's own choice, then `--theme` for one run.

**PDF.** Only `organisation` and `logo` can be set, and they affect the cover only. The PDF's style lives in `pdf-style/official.css`. There is deliberately no setting, flag or file that changes it, and nothing in a docs repo or a person's settings can. To change the style, change that file in a reviewed commit; if the repository host supports it, put it under CODEOWNERS.

## Docs repos

Each docs repo should have a `.lore.yaml` with a stable `id`, because the id appears in cross-repo links and in every PDF's audit line:

```yaml
id: platform-docs
paths: ["docs/**"]
```

Only `id` and `paths` are read. A docs repo cannot set themes or PDF options, and the tool never runs anything from one.

## Sharing before there is a server

Until the repos are on a shared host, a bare repo on a network share or over SSH works, as do `git bundle` files. Whatever you use, make PDFs that leave the team from a tagged commit that is in the shared repo, so the hash printed on the page can be looked up by anyone.

## Checking in CI

`lore check --strict` exits non-zero on any problem, and `--json` gives a report. A check in CI keeps links from rotting.

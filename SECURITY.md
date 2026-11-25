# Security policy

## Reporting a vulnerability

Please report a security problem **privately**, not in a public issue.

- Use GitHub's **Report a vulnerability** button on the repository's *Security* tab (private vulnerability reporting), or
- email **darcsixsystems@gmail.com** with "Lore security" in the subject.

Say what you found, the version (`lore --version`), your operating system, and how to reproduce it. Please do not test against other people's data or systems. We will reply within a few working days, keep you informed, and credit you in the release notes if you wish.

## Supported versions

Security fixes go into the latest release. Until 1.0.0 that is the latest `0.x` release; after it, the latest 1.x release.

## What Lore is meant to guarantee

Lore treats the documents it opens as untrusted, and these properties are protected by tests. A report that breaks one of them is a vulnerability:

- **Local only.** The app listens on `127.0.0.1`, behind a single-use login link and a session cookie, with host and origin checks. It talks to nobody else.
- **Documents cannot run code.** Rendered documents are sanitised; HTML documents are served from a sandboxed origin with a content security policy; the page forbids inline script. Nothing from a docs repo is executed.
- **Files stay inside the repository.** Every path goes through one function that follows links and refuses anything outside the repo or inside `.git`. Only Markdown and AsciiDoc files can be written, and only through the editor's save, create and rename.
- **Git is read-only.** Lore only runs the git commands on a fixed allow-list, none of which changes a repository or uses the network. The one exception is `lore update`, which updates Lore's own folder when you run it.
- **PDF style cannot be overridden** by a document, a repository or a person's settings.

Things that are not vulnerabilities: a document that shows a wrong or ugly picture, a very large document that is slow to render (there are size limits, and an over-limit document should be refused, not crash the app), and anything that needs you to run an untrusted command yourself.

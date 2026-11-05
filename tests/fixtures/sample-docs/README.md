---
title: Platform Documentation
---
# Platform Documentation

Welcome. This repository holds the engineering documentation for the platform.

## Where to start

- [Architecture overview](guide/architecture.adoc), the big picture, written in AsciiDoc
- [API guide](guide/api.md#authentication), request formats and error handling
- [Release notes](reference/release-notes.html), a standalone HTML page
- [Missing page](guide/not-written-yet.md), a link to a document that doesn't exist yet

> **Note**
> Everything here is rendered from the repository on disk, so what you see is what is checked out.

## Quick example

```bash
curl -s -H "Authorization: Bearer $TOKEN" https://api.example.com/v2/items | jq '.items[0]'
```

![Request flow](assets/diagram.svg)

![Remote image](https://example.com/tracker.png)

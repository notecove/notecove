---
status: active
date: 2026-05-14
tags: [website, agent, llms, seo, llms.txt, json-ld, semantic-html, sitemap]
---

# Agent Legibility

**Status:** Active
**Tags:** website, agent, llms, seo, llms.txt, json-ld, semantic-html, sitemap

## Overview

The NoteCove website should be legible to both human readers and AI agents/LLMs. This means providing machine-readable entry points that help agents understand the site structure, navigate content, and extract structured information.

This is motivated by the growing use of LLMs and AI coding agents that consume documentation — having clear signals for these tools improves the developer experience and increases the likelihood that agents accurately reference NoteCove documentation.

## Principles

- **Human-first, machine-friendly second**: The site is built for humans; machine-readable additions are supplementary, not a rewrite.
- **Static-first**: Machine-readable files are static (served from `public/`) so they require no build-time logic and survive framework changes.
- **Maintain with content**: When pages are added, removed, or restructured, the machine-readable files must be updated in the same PR.

## llms.txt

An `llms.txt` file at the site root (`/llms.txt`) provides a concise, structured index of key content for LLMs consuming the site.

**Format:** Follows the [llmstxt.org](https://llmstxt.org) standard:

```markdown
# Site Name

> Brief description

## Section

- [Page Title](URL): Description
```

**Location:** `website/public/llms.txt` — served at `https://notecove.io/llms.txt`

**Content coverage:**

- Product homepage and download page
- Docs: tutorials, how-to guides, features, reference, explanation
- MCP server documentation (key developer-facing feature)
- Blog posts
- Changelog
- Legal pages (privacy policy, terms of service)

**Maintenance:** When doc pages are added, removed, or restructured, update `llms.txt` in the same change.

## JSON-LD Structured Data

Planned: Add JSON-LD `SoftwareApplication` schema to the homepage and download page so search engines and AI agents can extract structured product metadata (name, description, OS requirements, download URL, version).

This is tracked in the parent epic (NOTE-dw0) — not yet implemented.

## Semantic HTML

The website already uses semantic HTML elements (`<nav>`, `<main>`, `<section>`, `<article>`, etc.) via Astro layouts. When adding or refactoring pages:

- Prefer semantic elements over bare `<div>`/`<span>`
- Use heading hierarchy correctly (`h1` → `h2` → `h3`)
- Ensure interactive elements use `<button>`, `<a>`, or appropriate ARIA roles

## Sitemap

The site auto-generates a sitemap via `@astrojs/sitemap` (configured in `astro.config.mjs`). This covers search engine discovery. No manual maintenance required.

## robots.txt

Planned: Add a `robots.txt` to direct crawlers. The sitemap URL should be referenced from `robots.txt`. Not yet implemented.

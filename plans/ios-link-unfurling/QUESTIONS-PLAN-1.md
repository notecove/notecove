# Plan Review Questions

One question emerged from the plan critique:

## Question: Maximum Image Size for Thumbnail Proxy

When fetching remote thumbnail images to convert to base64 data URLs, should we set a maximum size limit?

Large images could:

- Use significant memory during base64 encoding
- Bloat the database cache
- Slow down fetching

**Options:**

- **A) No limit** - Cache whatever we fetch (simpler, but riskier)
- **B) 2MB limit (Recommended)** - Skip images larger than 2MB, fall back to remote URL
- **C) 500KB limit** - More aggressive, may skip some valid thumbnails

Typical oEmbed thumbnails are 50-500KB, so 2MB is generous but protective.

B sounds good

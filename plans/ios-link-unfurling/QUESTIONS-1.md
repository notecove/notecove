# Questions - Phase 1

## Summary of Existing Implementation

After analyzing the codebase, I discovered that **link unfurling on iOS is partially implemented already**:

### Already Implemented ✅

1. **OEmbedService.swift** - Fully functional service that:
   - Fetches oEmbed data from providers (YouTube, Vimeo, Twitter, Spotify, etc.)
   - Falls back to HTML metadata scraping (OpenGraph, Twitter Cards)
   - Has 5-minute in-memory cache
   - Returns structured `OEmbedResult` with title, description, thumbnailUrl, etc.

2. **NoteEditorView.swift handlers** - `handleFetchOEmbed()` and `handleFetchChipMetadata()` bridge calls between Swift and WebView

3. **iOS Editor Bundle (TypeScript)** - Complete `iOSOEmbedUnfurl` TipTap extension:
   - Renders preview cards with loading, error, and success states
   - Communicates with Swift via `postToSwift('fetchOEmbed', ...)`
   - Handles results via `setOEmbedResult()` API

4. **CSS Styling** - Complete styles in ios-editor.html:
   - `.unfurl-card` with thumbnail, title, meta sections
   - Loading skeleton animation
   - Error state with retry button
   - Light/dark mode support

### NOT Implemented ❌

1. **Paranoid Mode enforcement** - OEmbedService.swift makes network requests without checking `ParanoidMode.isEnabled`

2. **Database caching** - No persistent cache tables (favicon_cache, thumbnail_cache, oembed_fetch_cache) like desktop has

3. **Thumbnail caching/data URL conversion** - Thumbnails are remote URLs, not cached as base64 data URLs

4. **Link display preference** - Desktop has 'secure'/'chip'/'unfurl'/'link' modes; iOS doesn't

---

## Questions for User

### 1. Scope Clarification - This is Mostly Done?

The core link unfurling appears to be **already working** in iOS. The main gaps are:

- Paranoid Mode enforcement (easy fix - ~10 lines of code)
- Persistent database caching (more work - new tables, migration, fetch/store logic)
- Link display preferences (complex - UI settings, state management)

**Question:** Should we:

- **A) Full scope**: Add Paranoid Mode enforcement + database caching + link display preferences (matching desktop)
- **B) Minimal scope**: Just add Paranoid Mode enforcement (the security requirement) and verify the feature works
- **C) Middle ground**: Add Paranoid Mode + database caching, but defer link display preferences

A

### 2. Database Cache Tables

Desktop has three cache tables:

- `favicon_cache` - domain → base64 data URL
- `thumbnail_cache` - url → base64 data URL + size
- `oembed_fetch_cache` - url → raw JSON response

iOS currently only has in-memory 5-minute cache.

**Question:** For persistent caching, should we:

- **A) Match desktop schema exactly** - Add all 3 tables with same structure
- **B) Simplified iOS-only approach** - Single unified cache table (simpler but diverges from desktop)
- **C) No persistent cache for now** - Keep memory-only cache (simplest, no schema changes)

A

### 3. Thumbnail Image Caching

Desktop converts remote thumbnail URLs to base64 data URLs stored in SQLite. This:

- Enables offline viewing of previews
- Increases database size
- Adds complexity (fetch image → encode → store)

iOS could:

- **A) Match desktop** - Store thumbnails as base64 data URLs
- **B) Use iOS disk cache** - Let URLSession handle caching naturally (simpler)
- **C) Hybrid** - Cache in a file system location that can be cleared with app cache

**Question:** Which approach for thumbnail storage?

A

### 4. Cache Invalidation

Desktop has:

- Session cache: 5 minutes
- Stale warning: 30 days (shows indicator, allows manual refresh)
- No automatic expiration for thumbnails

**Question:** Should iOS match these policies, or use different TTLs for mobile (e.g., more aggressive cleanup due to storage constraints)?

same policies

### 5. Content Security Policy

The iOS editor's CSP (`ios-editor.html` line 6) currently has:

```
img-src 'self' notecove: data: blob:;
```

Remote thumbnail URLs (e.g., `https://i.ytimg.com/...`) would be blocked.

**Options:**

- **A) Relax CSP** - Add `https:` to `img-src` to allow remote images
- **B) Proxy through Swift** - Fetch images in Swift, pass as data URLs (more secure, more work)
- **C) Use iOS scheme handler** - Similar to how `notecove:` scheme works for local images

**Question:** How should we handle remote thumbnail images given the CSP?

Which is safest and most likely to work

### 6. Website Documentation Update

The current link-unfurling.md page doesn't mention platform availability. Should this feature be listed as:

- Available on Desktop (already)
- Coming to iOS (this work)

**Question:** Should we update the website docs to indicate iOS support once implemented?

## Once implemented mention that it's available on ios also

## Implementation Considerations (No Questions)

These are noted but don't require decisions:

1. **oEmbed providers** - iOS already has YouTube, Vimeo, Twitter, Spotify, SoundCloud, Flickr, TikTok, CodePen, Giphy. Desktop has more via shared registry. Can sync later.

2. **Rate limiting** - OEmbedService already has timeouts (10s). No explicit rate limiting but duplicate request prevention via cache.

3. **Error handling** - Already distinguishes NOT_FOUND vs NETWORK_ERROR for retry logic.

4. **Typing performance** - The request-response pattern with debounce already protects against typing lag.

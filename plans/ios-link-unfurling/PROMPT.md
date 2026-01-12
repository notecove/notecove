# iOS Link Unfurling Feature

## Goal

Implement link preview cards on iOS, showing rich previews (title, description, image) for URLs pasted into notes, matching desktop behavior.

## Background

The desktop app has link unfurling that:

- Detects URLs in note content
- Fetches oEmbed/OpenGraph metadata
- Displays preview cards with title, description, image
- Caches fetched metadata in the database

iOS currently has no link unfurling - Phase 5.5 was deferred because it requires substantial infrastructure work.

## Requirements

### Core Functionality

1. **Detect URLs** - Identify links in note content
2. **Fetch metadata** - oEmbed or OpenGraph scraping
3. **Display preview cards** - Rich inline previews in editor
4. **Cache metadata** - Store fetched data to avoid re-fetching
5. **Paranoid Mode** - Disable all network fetching when enabled

### UI/UX

- Preview cards match desktop styling
- Loading state while fetching
- Error state for failed fetches
- Tap preview to open URL in Safari
- Option to remove/collapse preview

### Technical

- Network layer for oEmbed/OpenGraph requests
- Database table for metadata cache
- TipTap extension for rendering previews
- Respect Paranoid Mode setting (no network requests)
- Handle rate limiting and timeouts

## Desktop Reference

Look at the desktop implementation for guidance:

- `packages/desktop/src/renderer/src/components/EditorPanel/` - Link preview UI
- `packages/shared/src/database/schema.ts` - Link cache tables
- TipTap extensions for link handling

## Implementation Considerations

1. **oEmbed vs OpenGraph** - Which to prioritize? Both?
2. **Network Layer** - URLSession with proper timeouts
3. **Cache Invalidation** - How long to cache? Refresh strategy?
4. **Image Handling** - Download and store preview images?
5. **Performance** - Batch requests? Debounce during typing?
6. **Privacy** - Paranoid Mode must block all fetching

## oEmbed Providers

Common providers to support:

- YouTube, Vimeo (video)
- Twitter/X (tweets)
- GitHub (repos, gists)
- Spotify (tracks, playlists)
- Generic OpenGraph fallback

## Out of Scope

- Video playback in preview
- Interactive embeds (e.g., playable Spotify)
- Custom preview layouts per provider

## Success Criteria

- [ ] URLs in notes show preview cards
- [ ] Preview includes title, description, image
- [ ] Previews cached in database
- [ ] Paranoid Mode disables all fetching
- [ ] Loading and error states handled
- [ ] Tap preview opens URL in Safari
- [ ] Performance acceptable (no typing lag)

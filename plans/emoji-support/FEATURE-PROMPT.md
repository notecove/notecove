# Feature Prompt: Emoji Support for Notecove

## Overview

Implement comprehensive emoji support similar to Discord and Slack, allowing users to use both standard Unicode emojis and custom emoji packs (like blob emojis) throughout the application.

## Core Requirements

### 1. Emoji Autocomplete

- **Trigger**: Typing `:` followed by text (e.g., `:blo`)
- **Matching**: Substring match on emoji shortcodes
- **UI**: Show autocomplete suggestions immediately upon typing `:` (minimum 1 character after `:`)
- **Display**: Grid layout showing 20 emojis at a time (5 wide × 4 tall)
- **Completion**:
  - Tab, Enter, or Click to insert selected emoji
  - Escape key to dismiss autocomplete
- **Examples**:
  - `:grin:` → 😁 (standard Unicode emoji)
  - `:blobwink:` → animated blob winking (custom emoji)
  - `:blo` → shows all blob-related emojis (substring match)

### 2. Platform Support

**Must work on both Desktop and iOS:**

- Desktop: Electron with TipTap editor
- iOS: TipTap editor in WKWebView
- Both platforms share the same TipTap extensions

### 3. Usage Contexts

Emojis should work in:

- **Note editor** (main TipTap editor)
- **Note titles** (custom emojis render properly)
- **Comments** (both comment text and reactions)
- **Comment reactions picker** (enhanced with custom emojis)

### 4. Emoji Picker UI

- **Slack-style emoji picker panel** with:
  - Grid display of emojis with categories
  - Search functionality (by name, shortcode, or tags)
  - Recently used emojis section
  - Category tabs for organization
- **Trigger methods**:
  - Button in formatting toolbar
  - Button in autocomplete dropdown
- **Features**:
  - Long-press/right-click shows skin tone variants (for Unicode emojis)
  - Visual indicator for emojis with variants
  - Categories organized by type

### 5. Emoji Sources

#### Standard Unicode Emojis

- Use **emojibase** library for comprehensive Unicode emoji support
- Includes official emoji names, shortcodes, categories, skin tone variants, and search keywords
- Standard categories (matches system emoji keyboards):
  - 😀 Smileys & People
  - 🐻 Animals & Nature
  - 🍔 Food & Drink
  - ⚽ Activities
  - ✈️ Travel & Places
  - 💡 Objects
  - 🔣 Symbols
  - 🚩 Flags

#### Custom Emoji Packs

- **Blob Emoji**: Use Blobmoji from GitHub (https://github.com/C1710/blobmoji) - MIT licensed
  - Includes "Blob Emoji", "Blob Emoji 2: Google Blobs", "Blob Emoji 3: Emotions"
  - Animated WebP format
- **User Custom Packs**: Users can import/create their own emoji packs

#### Custom Categories

- ⭐ Recently Used (auto-populated per user)
- 📦 Custom Packs (user's uploads)
- 🎨 Blob Emoji (separate category for each pack)

## Technical Specifications

### 1. Storage Format

**APPROVED: Animated WebP**

- WebP format for all custom emoji images (animated and static)
- Benefits: Excellent compression, broad browser/mobile support, animation controls
- Setting to disable animations (CSS: `animation-play-state: paused`)

### 2. CRDT Representation

**APPROVED: Plain Text `:shortcode:`**

- Store emojis as literal text in Yjs CRDT: `Hello :blobwink: world`
- Client-side rendering: Replace `:shortcode:` with `<img>` during display
- Benefits:
  - ✅ Simplest CRDT representation (just text)
  - ✅ Markdown compatible (exports as `:emoji:`)
  - ✅ Clipboard works perfectly (copies as `:emoji:` text)
  - ✅ Search works automatically (can search for `:blobwink:`)
  - ✅ Resilient to missing packs (shows `:emoji:` as fallback)
  - ✅ Collaboration-friendly (no custom CRDT logic)
  - ✅ Backward compatible (old clients show text)

### 3. Storage Directory Structure

**IMPORTANT CONSTRAINT**: Emoji packs are **per-storage-directory**. SD1 might have `:blobgrin:` while SD2 does not. If you create a note in SD2, you cannot use `:blobgrin:`. The available emoji packs depend on which SD you're currently using.

**CRITICAL ARCHITECTURAL CONSIDERATION**: Everything in the SD is single-writer, but other nodes need to learn when emoji packs become available. This is a **combination of blob storage and SD collaborative configuration**, which means it requires **CRDT-based synchronization**. The storage system being revamped should handle this pattern.

**Proposed Structure** (to be adapted to new storage system):

```
storage-directory/
├── emojis/
│   ├── packs/
│   │   ├── blob-emoji/
│   │   │   ├── manifest.json          # Pack metadata
│   │   │   └── images/
│   │   │       ├── blobwink.webp
│   │   │       ├── blobconcerned.webp
│   │   │       └── ...
│   │   ├── blob-emoji-2-google/
│   │   │   ├── manifest.json
│   │   │   └── images/...
│   │   └── custom-user-pack/
│   │       ├── manifest.json
│   │       └── images/...
│   └── custom/                        # Individual uploaded emojis
│       ├── mylogo.webp
│       └── ...
```

**manifest.json format**:

```json
{
  "id": "blob-emoji",
  "name": "Blob Emoji",
  "version": "1.0.0",
  "author": "blobs.gg",
  "license": "MIT",
  "source": "https://github.com/C1710/blobmoji",
  "emojis": [
    {
      "shortcode": "blobwink",
      "filename": "blobwink.webp",
      "category": "smileys",
      "tags": ["wink", "smile", "happy"],
      "animated": true
    },
    {
      "shortcode": "blobconcerned",
      "filename": "blobconcerned.webp",
      "category": "smileys",
      "tags": ["concerned", "worried"],
      "animated": false
    }
  ]
}
```

### 4. Database Schema

**New tables** (adapt to new storage system schema patterns):

```sql
CREATE TABLE emoji_packs (
  id TEXT PRIMARY KEY,           -- e.g., "blob-emoji"
  sd_id TEXT NOT NULL,           -- which storage directory
  name TEXT NOT NULL,            -- display name
  enabled BOOLEAN DEFAULT 1,
  priority INTEGER DEFAULT 0,    -- for autocomplete ordering
  installed_at INTEGER NOT NULL,
  metadata TEXT                  -- JSON with version, author, license, etc.
);

CREATE TABLE emojis (
  id TEXT PRIMARY KEY,           -- UUID
  pack_id TEXT,                  -- NULL for custom individual emojis
  sd_id TEXT NOT NULL,
  shortcode TEXT NOT NULL,       -- e.g., "blobwink"
  filename TEXT NOT NULL,        -- relative path from pack/custom dir
  category TEXT,                 -- e.g., "smileys", "people", "animals"
  tags TEXT,                     -- JSON array for search
  animated BOOLEAN DEFAULT 0,
  use_count INTEGER DEFAULT 0,   -- for recently used tracking
  last_used_at INTEGER,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (pack_id) REFERENCES emoji_packs(id) ON DELETE CASCADE
);

CREATE INDEX idx_emojis_shortcode ON emojis(shortcode);
CREATE INDEX idx_emojis_pack_id ON emojis(pack_id);
CREATE INDEX idx_emojis_last_used ON emojis(last_used_at DESC);
```

**Key considerations**:

- UI should generally never talk to SD storage layer directly (use database)
- Recently used tracking is **per-user**, global across all notes in that storage directory
- Emoji availability is **per-storage-directory** (different SDs can have different emoji packs)

### 5. Settings UI

**New "Emojis" tab** in Settings dialog with ability to:

- Upload individual emoji images
- Import entire emoji packs (folder or ZIP file)
- Remove/disable emoji sets
- Reorder emoji sets (priority for autocomplete)
- Set custom shortcuts (e.g., `:mylogo:` → custom company logo)
- Toggle "Disable animations" setting (for performance/accessibility)

**Platform-specific features**:

- **Desktop**:
  - Drag-and-drop to add custom emojis
  - Browse/import from file system
- **iOS**:
  - Same settings tab with appropriate mobile UI
  - Photo picker for individual emoji uploads

### 6. Import Support

**Format support**:

- **Folder import**: Auto-detect shortcodes from filenames (e.g., `myemoji.webp` → `:myemoji:`)
- **ZIP import**: Optional manifest.json inside ZIP
- **Discord/Slack**: Document export process for users (requires admin access to export from those platforms)

### 7. Behavior Specifications

#### Animation

- Loop animations continuously (not once, not on hover)
- Setting to disable all animations globally

#### Clipboard & Export

- **Copy text with emojis**: Should copy as `:emojiname:` text
- **Markdown export**: Emojis export as `:emojiname:`
- **Missing packs**: If viewing note on device without emoji pack, show `:emojiname:` as plain text fallback

#### Search

- Users can search notes for `:emoji:` shortcode text
- Search should also match emoji names/tags (e.g., searching "smile" finds notes with `:smile:` or `:grin:`)

#### Skin Tone Variants

- Long-press/right-click on Unicode emoji shows variant picker (standard iOS/Android pattern)
- Optional: Default skin tone preference in settings

## Implementation Approach

### TipTap Extension

Create a new TipTap extension for emoji support (similar to `AtMention.ts`, `Hashtag.ts`):

- Register decoration plugin to replace `:shortcode:` with `<img>` elements
- Handle autocomplete popup with substring search
- Integrate with emoji database for lookups
- Support both Unicode emojis (via emojibase) and custom emojis

### Editor Integration

- Add emoji picker button to formatting toolbar (Desktop and iOS)
- Enhance autocomplete with emoji-specific UI (grid layout, categories)
- Add emoji button to comment input areas
- Enhance reaction picker with custom emoji support

### Collaboration Compatibility

Must ensure emojis work correctly with:

- ✅ Multiple users editing same note (Yjs CRDT handles as plain text)
- ✅ Search across notes
- ✅ Markdown export/import
- ✅ Copy/paste between notes
- ✅ Mobile vs Desktop rendering differences (same TipTap extensions)

## Design Notes

### Ease of Emoji Pack Swapping

**Critical requirement**: Emoji packs should be easy to swap out or remove if licensing becomes unclear. The implementation should be modular:

- Blob emojis stored in separate pack folders
- Manifest files include licensing/attribution
- Removing a pack is just deleting a folder (after removing DB entries)
- No hardcoded emoji references in application code

### Progressive Enhancement

Implementation should support:

1. **Phase 1**: Standard Unicode emojis via emojibase (works immediately)
2. **Phase 2**: Blob emoji pack integration (bundled with app)
3. **Phase 3**: Custom emoji pack import/management

## Testing Checklist

- [ ] Autocomplete triggers on `:` with substring match
- [ ] Grid layout shows 20 emojis (5×4)
- [ ] Tab/Enter/Click completes emoji insertion
- [ ] Escape dismisses autocomplete
- [ ] Emojis render in editor, titles, comments
- [ ] Emoji picker opens from toolbar button
- [ ] Categories and search work in picker
- [ ] Recently used tracking updates correctly
- [ ] Skin tone variants show on long-press
- [ ] Animation toggle setting works
- [ ] Copy/paste preserves `:shortcode:` format
- [ ] Markdown export shows `:shortcode:`
- [ ] Missing packs show fallback text
- [ ] Search finds notes by emoji shortcode
- [ ] Collaboration: emojis sync between users
- [ ] iOS and Desktop both work identically
- [ ] Import from folder/ZIP works
- [ ] Per-SD emoji pack isolation works correctly
- [ ] Drag-and-drop works on Desktop
- [ ] Custom emoji upload/management works

## Open Questions for Implementation

These should be addressed after the storage system revamp is complete:

1. **Storage System Integration**: How does the new storage system handle CRDT-based synchronization for collaborative configuration (emoji pack availability)?
2. **Blob Storage Pattern**: What's the recommended pattern for storing emoji image files in the new storage system?
3. **Cross-SD Sync**: Should there be a way to sync emoji packs across storage directories, or keep them strictly isolated?
4. **Built-in Packs**: Should blob emoji packs be bundled with the app, or downloaded on first use?
5. **Pack Updates**: How should emoji pack updates be handled (versioning, migration)?

## Success Criteria

- Users can type `:blobwink:` and see an animated winking blob emoji
- Users can type `:grin:` and see 😁 (standard Unicode emoji)
- Autocomplete shows relevant suggestions with substring matching
- Emoji picker provides Discord/Slack-like experience
- Custom emoji packs can be imported and managed through settings
- Everything works identically on Desktop and iOS
- Emojis collaborate correctly (sync as plain text `:shortcode:`)
- Per-SD emoji pack isolation works as expected
- Easy to swap out or remove emoji packs if needed

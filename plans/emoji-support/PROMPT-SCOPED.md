# Emoji Support - Phase 1: Pre-installed Emojis Only

## Scope for Initial Implementation

Implement emoji autocomplete and picker with **pre-installed emoji packs only**. Custom emoji pack management is deferred to a future phase after the storage system revamp is complete.

## In Scope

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

- **Desktop**: Electron with TipTap editor
- **iOS**: TipTap editor in WKWebView
- Both platforms share the same TipTap extensions

### 3. Usage Contexts

Emojis should work in:

- **Note editor** (main TipTap editor)
- **Note titles** (custom emojis render properly)
- **Comments** (comment text only - reactions enhancement deferred)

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
  - Categories organized by type

### 5. Pre-installed Emoji Sources

#### Standard Unicode Emojis

- Use **emojibase** library for comprehensive Unicode emoji support
- Includes official emoji names, shortcodes, categories, skin tone variants, and search keywords
- Standard categories:
  - 😀 Smileys & People
  - 🐻 Animals & Nature
  - 🍔 Food & Drink
  - ⚽ Activities
  - ✈️ Travel & Places
  - 💡 Objects
  - 🔣 Symbols
  - 🚩 Flags

#### Blob Emoji Packs (Pre-installed)

- **Source**: Blobmoji from GitHub (https://github.com/C1710/blobmoji) - MIT licensed
- **Packs included**:
  - "Blob Emoji" (classic blobs)
  - "Blob Emoji 2: Google Blobs"
  - "Blob Emoji 3: Emotions"
- **Format**: Animated WebP
- **Storage**: Bundled with application (in app assets, not SD)

#### Custom Categories

- ⭐ Recently Used (auto-populated per user)
- 🎨 Blob Emoji (for each pre-installed blob pack)

## Technical Specifications

### 1. Storage Format

- **WebP format** for all custom emoji images (animated and static)
- Setting to disable animations (CSS: `animation-play-state: paused`)

### 2. CRDT Representation

- Store emojis as literal text in Yjs CRDT: `Hello :blobwink: world`
- Client-side rendering: Replace `:shortcode:` with `<img>` during display
- Benefits: Simple, markdown-compatible, clipboard-friendly, search works automatically

### 3. Emoji Assets Location

- **Desktop**: `packages/desktop/src/renderer/public/emojis/` or similar static assets folder
- **iOS**: Bundle resources in Xcode project
- **Structure**:
  ```
  public/emojis/
  ├── blob-emoji/
  │   ├── blobwink.webp
  │   ├── blobconcerned.webp
  │   └── ...
  ├── blob-emoji-2/
  │   └── ...
  └── blob-emoji-3/
      └── ...
  ```

### 4. Emoji Metadata

- **In-memory registry** (no database needed for pre-installed emojis)
- Load emoji metadata from JSON manifests at app startup
- Manifest format:
  ```json
  {
    "id": "blob-emoji",
    "name": "Blob Emoji",
    "emojis": [
      {
        "shortcode": "blobwink",
        "filename": "blobwink.webp",
        "category": "smileys",
        "tags": ["wink", "smile", "happy"],
        "animated": true
      }
    ]
  }
  ```

### 5. Recently Used Tracking

- Store recently used emoji shortcodes in **user preferences/settings**
- Persist to database in user settings table or localStorage
- Track per-user (not per-SD since emojis are global)

### 6. Settings UI

- **Appearance Settings tab** (existing tab)
- Add toggle: "Disable emoji animations" (for performance/accessibility)
- No custom emoji management UI in this phase

### 7. Behavior Specifications

#### Animation

- Loop animations continuously
- Respect "Disable animations" setting

#### Clipboard & Export

- Copy text with emojis: copies as `:emojiname:` text
- Markdown export: emojis export as `:emojiname:`
- No missing packs issue (all emojis are pre-installed)

#### Search

- Users can search notes for `:emoji:` shortcode text
- Search should also match emoji names/tags

#### Skin Tone Variants

- Long-press/right-click on Unicode emoji shows variant picker
- Use emojibase variant data

## Implementation Approach

### TipTap Extension

Create a new TipTap extension for emoji support (similar to `AtMention.ts`, `Hashtag.ts`):

- Register decoration plugin to replace `:shortcode:` with `<img>` elements
- Handle autocomplete popup with substring search
- Integrate with in-memory emoji registry for lookups
- Support both Unicode emojis (via emojibase) and blob emojis

### Editor Integration

- Add emoji picker button to formatting toolbar (Desktop and iOS)
- Enhance autocomplete with emoji-specific UI (grid layout, categories)
- Render emojis in titles (if they use custom blobs)

### Emoji Service/Registry

Create a shared emoji service:

- Loads emoji metadata from manifests at startup
- Provides search/lookup API
- Tracks recently used emojis
- Returns emoji image URLs for rendering

## Out of Scope (Deferred to Phase 2)

- ❌ Custom emoji pack uploads/imports
- ❌ Per-SD emoji pack storage
- ❌ CRDT sync for emoji pack availability
- ❌ Emoji pack management UI (beyond animation toggle)
- ❌ Discord/Slack import
- ❌ ZIP/folder import
- ❌ Comment reaction picker enhancement (keep existing reactions for now)
- ❌ Drag-and-drop emoji upload

## Success Criteria

- Users can type `:blobwink:` and see an animated winking blob emoji
- Users can type `:grin:` and see 😁 (standard Unicode emoji)
- Autocomplete shows relevant suggestions with substring matching
- Emoji picker provides Discord/Slack-like experience
- Everything works identically on Desktop and iOS
- Emojis collaborate correctly (sync as plain text `:shortcode:`)
- Pre-installed blob emojis work without any SD storage concerns
- Animation toggle setting works
- Recently used emojis are tracked and displayed

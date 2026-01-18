# Questions: Link to Heading in Note

## Current Understanding

After analyzing the codebase, I understand:

1. **Current link format**: `[[note-id]]` where note-id is a UUID (full or compact format)
2. **Pattern regex**: `/\[\[([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[A-Za-z0-9_-]{22})\]\]/gi`
3. **Autocomplete**: User types `[[`, gets a list of notes, selects one, and `[[note-id]]` is inserted
4. **Navigation**: Single-click navigates via `onNavigateToNote(noteId)`, double-click opens in new window
5. **Scroll restoration**: Currently based on saved scroll/cursor position, not specific anchors

## Questions

### 1. Heading Link Format

What format should heading links use?

**Option A (Recommended)**: `[[note-id#heading-slug]]`

- Uses standard URL fragment syntax
- Slug would be derived from heading text (e.g., "My Heading" → "my-heading")
- Matches common conventions (GitHub markdown, wiki systems)

**Option B**: `[[note-id#heading-id]]`

- Generate unique IDs for each heading
- More stable if headings change
- Requires persisting heading IDs in document

Which do you prefer? (I recommend Option A for simplicity)

A

### 2. Autocomplete UX Flow

When the user types `[[note-title#`, how should heading suggestions work?

**Option A (Recommended)**: Two-stage autocomplete

1. User types `[[` → show note list
2. User selects a note OR types note title
3. User types `#` → show heading list from that note
4. User selects heading → insert `[[note-id#heading-slug]]`

**Option B**: Single dropdown with both

- Show notes initially
- After `#`, show headings nested under the selected note

Which approach do you prefer? (I recommend Option A for clearer UX)

A

### 3. Heading Discovery

How should we extract headings from a note?

**Option A (Recommended)**: Parse ProseMirror document on-demand

- When user types `#`, fetch the target note's content via IPC
- Extract all heading nodes (h1, h2, h3, h4, h5, h6)
- Fast and doesn't require storage changes

**Option B**: Pre-index headings in database

- Store heading list per note in NoteCache or separate table
- Keep updated when note content changes
- Faster autocomplete but more complexity

Which approach? (I recommend Option A initially - we can optimize later if needed)

A

### 4. What Heading Levels to Support?

Should we include all heading levels (h1-h6) or only specific ones?

**Option A (Recommended)**: All heading levels (h1-h6)
**Option B**: Only h1-h3
**Option C**: Configurable

A

### 5. Display in Autocomplete

When showing headings in the autocomplete dropdown, what information should be displayed?

**Option A (Recommended)**: `## Heading Text` (show heading level indicator + text)
**Option B**: Just the heading text
**Option C**: Heading text + context (e.g., parent heading for nested sections)

A

### 6. Navigation Behavior

When clicking a link like `[[note-id#heading-slug]]`:

**Option A (Recommended)**: Navigate to note and scroll to heading

- Use `scrollIntoView` on the heading element
- Override saved scroll position for this navigation

**Option B**: Navigate to note and highlight heading briefly

- Same as A but also add a visual highlight that fades

Which behavior? (I'm leaning toward B for better user feedback, but A is simpler)

B

### 7. Broken Heading Links

What should happen if the target heading no longer exists?

**Option A (Recommended)**: Navigate to note but show a toast/notification that heading wasn't found
**Option B**: Style the link as broken (similar to broken note links)
**Option C**: Navigate to note without notification (silent fallback)

A

### 8. Rendering Display

When displaying `[[note-id#heading-slug]]`, what should be shown?

**Option A (Recommended)**: `[[Note Title#Heading Text]]` (show both note title and heading)
**Option B**: `[[Note Title → Heading Text]]` (use arrow separator)
**Option C**: `[[Heading Text]]` (only show heading, assume user knows target note)

Which format?

A

### 9. Website Documentation

This is a desktop-only feature. Should this be added to the website feature documentation? It's an enhancement to the existing linking feature rather than a completely new feature. Let me know if you'd like it documented.

## yes add to docs -- it should be in ios as well, but ios is still coming up to speed.

**Please answer these questions so I can proceed with planning.**

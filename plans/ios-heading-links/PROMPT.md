# iOS Heading Links - Match Desktop Behavior

## Context

Phase 4.2 (Inter-Note Links) implemented basic `[[note-id]]` link autocomplete on iOS using the TipTap Suggestion plugin. Currently, selecting a note from the autocomplete popup inserts a link to the note.

Desktop supports `[[note-id#heading-id]]` links that:

1. Show headings in the autocomplete after selecting a note
2. Link to a specific heading within the note
3. Scroll to that heading when the link is clicked

iOS currently lacks this heading functionality.

## Current Implementation

**Files involved:**

- `packages/shared/src/ios-editor.ts` - Contains `iOSLinkAutocomplete` extension with TipTap Suggestion
- `packages/shared/src/ios-bridge.ts` - Has `extractHeadings(noteId)` method already implemented
- `packages/ios/NoteCove/Views/NoteEditorView.swift` - Has `handleSearchHeadingsForLink` Swift handler ready
- `packages/ios/NoteCove/CRDT/CRDTManager.swift` - Has `extractHeadings(noteId:)` method ready

The infrastructure for heading extraction exists. What's missing:

1. UI flow: After selecting a note, show its headings as a second step (or inline)
2. Inserting the correct format: `[[note-id#heading-id]]` instead of just `[[note-id]]`
3. Click navigation: Scrolling to the heading within the target note

## Desktop Behavior to Match

On desktop (`packages/desktop/src/renderer/src/components/EditorPanel/extensions/LinkAutocomplete.tsx`):

1. User types `[[`
2. Popup shows matching notes
3. User selects a note
4. Popup shows headings from that note (or "Link to entire note")
5. User selects a heading (or entire note)
6. Link is inserted as `[[note-id]]` or `[[note-id#heading-id]]`

When clicking a heading link:

1. Navigate to the target note
2. Wait for note to load
3. Scroll to the heading element (by ID or data attribute)

## Your Task

1. **Explore** the desktop implementation to understand exactly how it works
2. **Compare** with current iOS implementation
3. **Design** how to add heading support to iOS, considering:
   - Should headings appear inline in the same popup or as a second step?
   - How to handle the async nature of heading extraction
   - How to scroll to headings in WKWebView after navigation
4. **Ask questions** about any ambiguities and write to QUESTIONS-1.md

Do NOT implement yet. Just explore, analyze, and ask questions.

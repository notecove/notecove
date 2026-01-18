# Questions for Editor Fixes - Round 1

## Issue 1: Pin Button Functionality

**Current state:**

- The pin button in `NoteEditorView.swift:170-172` has an empty action handler: `Button(action: {}) { ... }`
- The iOS bridge has `setPinned(noteId, pinned)` in `ios-bridge-bundle.js:10561` but Swift CRDTManager doesn't expose it
- The note list context menu (`NoteListView.swift:132-176`) has move, info, delete but no pin/unpin option

**What I plan to implement:**

1. Add `togglePinNote(noteId:)` function to `CRDTManager.swift` that:
   - Calls bridge's `setPinned(noteId, !currentPinned)`
   - Saves the CRDT update to disk
   - Updates the database record
   - Posts `notesDidChange` notification
2. Wire up the pin button in `NoteEditorView` to call this function
3. Add "Pin"/"Unpin" option to note list context menu

**Question:**

- The editor currently shows `note.isPinned` from the `Note` model passed to it, but this isn't reactive to changes. Should the pin button:
  - (a) Use `@State` local state that's updated optimistically and refreshed from database notifications?
  - (b) Rely entirely on the `Note` model being re-pushed via `selectedNote` binding after DB updates?
  - I'm leaning toward (a) for immediate visual feedback. Does that align with your expectations?

## Not sure, but what I want is that after the user has acted (via the button or context menu for the item currently in the editor) that the pin button state reacts immediately.

## Issue 2: New Note Focus + Heading 1

**Current state:**

- `NoteListView.swift:541-591` creates a new note and sets `newlyCreatedNoteId` and `startInEditMode`
- `NoteEditorView` receives `startInEditMode: Bool` and sets `isEditing = startInEditMode` on appear
- `TipTapWebView.Coordinator` calls `loadContent()` when editor is ready, which calls `NoteCoveEditor.newDocument(noteId)`

**What I plan to implement:**

1. Modify the `newDocument(noteId)` JavaScript function to:
   - Insert a Heading 1 block as the first line
   - Set cursor position at the end of that line
2. Focus the editor automatically when creating a new note (call `NoteCoveEditor.focus()` after loading)

**Question:**

- When a new note is created and starts with H1, should the title extraction logic use that H1 text as the note title immediately? Or should it remain "Untitled" until the user types something?
- Currently title extraction happens on `onDisappear` and when toggling edit mode. Is that timing acceptable?

## Should use untitled until the user has typed something

## Issue 3: Blue Border Around Editor

**Current state:**

- I searched `ios-editor.html` and found no blue border styling
- The editor uses `outline: none` on `#editor` and `#editor:focus`
- Selection uses `rgba(0, 122, 255, 0.3)` but that's the selection highlight, not a border

**Question:**

- I cannot identify a blue border in the CSS. Can you describe:
  - When does the blue border appear? (On focus? Always? Only in edit mode?)
  - Where is it positioned? (Around the entire editor container? Around the WebView?)
- It might be a SwiftUI view modifier or WKWebView default styling that I'm not seeing in the HTML/CSS.

## it shows only when editing. it's positioned around the entire editor container AFAICT

## Issue 4: Scribble Position Offset

**Current state:**

- The bug: scribble positions are offset by line number (line 2 = 1 char left, line 3 = 2 chars left, etc.)
- This strongly suggests the position calculation isn't accounting for newline characters properly
- The scribble coordinate handling happens in ProseMirror's `posAtCoords()` function
- The code is in the minified `ios-editor-bundle.js`

**What I plan to investigate:**

1. Find the source files for `ios-editor-bundle.js` (likely in `packages/shared` or a separate editor package)
2. Look for Scribble-specific event handlers or coordinate conversion code
3. The pattern suggests each newline character (or line start) isn't being counted properly in the position mapping

**Question:**

- Do you have any more details about when the bug occurs?
  - Does it happen with all scribble gestures or specific ones (insert, delete, replace)?
  - Is it specific to certain block types (paragraphs, headings, lists)?
- Where are the source files for `ios-editor-bundle.js` located?

Seems to be happen to all scribble gestures. Doesn't seem specific to block types. Or at least I haven't noticed it
as for location of source files, IDK.

---

## Issue 5: Database Snapshots on Initial SD Load

**Current state:**

- Snapshots are saved in `NoteEditorView.onDisappear` via `CRDTManager.shared.saveNoteSnapshot(noteId:)`
- Snapshots are loaded in `CRDTManager.loadNoteStateForEditor(noteId:sdId:)` from `NoteSyncStateRecord`
- When starting with an SD, the system:
  1. Loads from cache if available
  2. Otherwise creates fresh note
  3. Then applies log files from disk

**What you're asking:**

- "Are we making database snapshots when initially starting with an SD?"

**Finding:**

- Snapshots are NOT created on initial load - they're only created when closing/navigating away from a note
- This means first open of a note after app launch requires full CRDT reconstruction from log files

**Question:**

- Should we create snapshots during initial sync? Possible approaches:
  - (a) Create snapshot after first successful load in `loadNoteStateForEditor`
  - (b) Have background sync create snapshots as it syncs notes
  - (c) Keep current behavior (only on close)
- Which approach would you prefer, or should this be deferred?

## B

## General Questions

1. **E2E Tests**: The prompt says to write failing e2e tests first. For iOS, this means XCUITests. Some of these issues (scribble position, blue border) might be hard to test via UI automation. Should I:
   - Write integration tests for the CRDT/database logic where possible?
   - Write UI tests for the user-visible behaviors (pin button, new note heading)?
   - Skip tests for issues that require manual verification?

write them where possible. But manual verification where you can't

2. **Commit Strategy**: The prompt says to commit after each issue is confirmed working. Should each issue be a separate commit, or can related issues be grouped?

each should be a separate commit

3. **Website Documentation**: None of these issues affect the website feature documentation since they're bug fixes to existing iOS features, not new features. Correct?
   correct

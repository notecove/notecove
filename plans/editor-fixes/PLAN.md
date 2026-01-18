# iOS Editor Fixes - Implementation Plan

**Overall Progress:** `20%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md)

---

## Tasks

### 1. 🟩 Pin Button Functionality

**Goal:** Make the pin button work in editor toolbar and add pin option to note list context menu

- [x] 🟩 **1.1 Write failing integration test for pin toggle**
  - Test that calling `togglePinNote` updates database `pinned` field
  - Test that CRDT metadata is updated with new pinned state
  - Add to `NoteCoveTests/` directory

- [x] 🟩 **1.2 Add `togglePinNote(noteId:sdId:)` to CRDTManager.swift**
  - Call bridge's `setPinned(noteId, newPinnedState)`
  - Save CRDT update to disk via `saveNoteUpdate`
  - Update database record via `DatabaseManager.upsertNote`
  - Post `notesDidChange` notification

- [x] 🟩 **1.3 Wire up pin button in NoteEditorView**
  - Add `@State private var displayIsPinned: Bool` for optimistic UI
  - Initialize from `note.isPinned` in init
  - Update on `.notesDidChange` notification
  - Call `CRDTManager.shared.togglePinNote()` in button action
  - Toggle `displayIsPinned` immediately for visual feedback

- [x] 🟩 **1.4 Add Pin/Unpin to note list context menu**
  - Add button before "Move to Folder" in `NoteListView.swift:148`
  - Show "Pin" or "Unpin" based on `note.isPinned`
  - Call `CRDTManager.shared.togglePinNote()`

- [x] 🟩 **1.5 Manual verification**
  - Verify pin button updates immediately in editor toolbar
  - Verify context menu pin/unpin works
  - Verify pinned notes sort to top of list

- [x] 🟩 **1.6 Update PLAN.md with completion status**

**Committed**

---

### 2. 🟥 New Note Focus + Heading 1

**Goal:** When creating a note, focus editor with cursor in a Heading 1 block

- [ ] 🟥 **2.1 Write failing UI test for new note behavior**
  - Create new note
  - Verify editor receives focus
  - (H1 verification may require manual check)

- [ ] 🟥 **2.2 Modify `newDocument` in ios-editor.ts**
  - Insert H1 block as first element instead of empty paragraph
  - Position cursor at end of H1 block
  - Rebuild ios-editor-bundle.js

- [ ] 🟥 **2.3 Add focus call after new note loads**
  - In `TipTapWebView.Coordinator.loadContent()`, call `NoteCoveEditor.focus()` for new documents
  - Ensure keyboard appears automatically

- [ ] 🟥 **2.4 Manual verification**
  - Create new note, verify H1 is first line
  - Verify cursor is positioned in H1
  - Verify keyboard appears
  - Verify title stays "Untitled" until user types

- [ ] 🟥 **2.5 Update PLAN.md with completion status**

**Commit after user confirmation**

---

### 3. 🟥 Blue Border Around Editor

**Goal:** Remove or style the blue border that appears when editing

- [ ] 🟥 **3.1 Investigate and identify the border source**
  - Check if it's `.ProseMirror:focus` outline (most likely)
  - Check if it's WKWebView system styling
  - Check if it's SwiftUI focus ring

- [ ] 🟥 **3.2 Add CSS to suppress/style the border**
  - Add `.ProseMirror:focus { outline: none; }` to `build-ios-editor.mjs` (HTML template)
  - Or add `.ProseMirror { outline: none; }` if always visible
  - Rebuild: `pnpm --filter @notecove/shared build:ios-editor`

- [ ] 🟥 **3.3 Manual verification**
  - Verify border no longer appears when editing
  - Verify no regression in selection highlighting

- [ ] 🟥 **3.4 Update PLAN.md with completion status**

**Commit after user confirmation**

---

### 4. 🟥 Scribble Position Offset Fix

**Goal:** Fix scribble input position being offset by line number

- [ ] 🟥 **4.1 Investigate scribble coordinate handling**
  - Examine `packages/shared/src/ios-editor.ts` for scribble handlers
  - Look for `posAtCoords`, `coordsAtPos`, or UITextInput protocol methods
  - Understand how line breaks affect position calculation

- [ ] 🟥 **4.2 Identify the bug**
  - The pattern (line N = N-1 chars offset) suggests newlines aren't counted
  - Or document position calculation excludes line start offsets
  - Document findings in this plan

- [ ] 🟥 **4.3 Implement fix**
  - Adjust coordinate conversion to account for newlines/line positions
  - Rebuild ios-editor-bundle.js

- [ ] 🟥 **4.4 Manual verification**
  - Test scribble on line 1 (should be correct)
  - Test scribble on line 2, 3, 4+ (should now be correct)
  - Test with different block types (paragraphs, headings, lists)

- [ ] 🟥 **4.5 Update PLAN.md with completion status**

**Commit after user confirmation**

---

### 5. 🟥 Database Snapshots During Background Sync

**Goal:** Create snapshots as background sync processes notes

- [ ] 🟥 **5.1 Write failing test for snapshot creation during sync**
  - Test that `BackgroundSyncService.syncNote` creates a snapshot
  - Add to `NoteCoveTests/` directory

- [ ] 🟥 **5.2 Modify BackgroundSyncService to save snapshots**
  - After successfully syncing a note, call `CRDTManager.saveNoteSnapshot(noteId:)`
  - Only save snapshot if note was loaded from disk (not from cache)
  - Skip if note is currently open in editor (check `NoteEditorBridge.shared`)

- [ ] 🟥 **5.3 Manual verification**
  - Launch app with fresh state
  - Verify snapshots are created during initial sync
  - Verify subsequent note opens are faster (use cached snapshot)

- [ ] 🟥 **5.4 Update PLAN.md with completion status**

**Commit after user confirmation**

---

## Build Commands

```bash
# Rebuild iOS editor bundle (after changes to ios-editor.ts or CSS)
pnpm --filter @notecove/shared build:ios-editor

# This automatically copies to packages/ios/NoteCove/Editor/Resources/
```

## File Locations Reference

| Component                   | File Path                                                            |
| --------------------------- | -------------------------------------------------------------------- |
| Pin button (empty action)   | `packages/ios/NoteCove/Views/NoteEditorView.swift:170-172`           |
| Note list context menu      | `packages/ios/NoteCove/Views/NoteListView.swift:132-176`             |
| CRDTManager                 | `packages/ios/NoteCove/CRDT/CRDTManager.swift`                       |
| iOS bridge (setPinned)      | `packages/ios/NoteCove/CRDT/Resources/ios-bridge-bundle.js:10561`    |
| iOS bridge source           | `packages/shared/src/ios-bridge.ts`                                  |
| iOS editor source           | `packages/shared/src/ios-editor.ts`                                  |
| iOS editor HTML (generated) | `packages/shared/scripts/build-ios-editor.mjs` (template at line 38) |
| Background sync             | `packages/ios/NoteCove/Sync/BackgroundSyncService.swift`             |
| Database manager            | `packages/ios/NoteCove/Database/DatabaseManager.swift`               |
| Integration tests           | `packages/ios/NoteCoveTests/`                                        |
| UI tests                    | `packages/ios/NoteCoveUITests/`                                      |

---

## Deferred Items

(Items moved here only with user approval)

- None

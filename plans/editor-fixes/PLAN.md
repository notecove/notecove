# iOS Editor Fixes - Implementation Plan

**Overall Progress:** `100%`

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

### 2. 🟩 New Note Focus + Heading 1 + Live Title

**Goal:** When creating a note, focus editor with cursor in a Heading 1 block, and update title as user types

- [x] 🟩 **2.1 Modify `loadFromYjs` in ios-editor.ts for H1 insertion**
  - Added `isNewNote` parameter to `loadFromYjs()`
  - Insert H1 block when `isNewNote` or document is empty
  - Position cursor at end of H1 block
  - Trigger immediate auto-save to sync H1 insertion
  - **Note:** `newDocument()` wasn't used - new notes go through `loadFromYjs`

- [x] 🟩 **2.2 Pass `isNewNote` flag from Swift to JS**
  - Added `isNewNote: Bool` parameter to `TipTapWebView` struct
  - Set `isNewNote = startInEditMode` when creating TipTapWebView
  - Pass flag to JS via `loadFromYjs()` call

- [x] 🟩 **2.3 Auto-enter edit mode for new notes**
  - Fixed Coordinator's `parent` reference not updating (changed `let` to `var`)
  - Added `context.coordinator.parent = self` in `updateUIView`
  - In "loaded" handler, call `setEditable(true)` before focus for new notes
  - Call `becomeFirstResponder()` and `NoteCoveEditor.focus()` to show keyboard

- [x] 🟩 **2.4 Live title updates during editing**
  - Import `extractTitleFromDoc` from shared title-extractor
  - Extract title in `performAutoSave()` using shared function
  - Send title with autoSave message: `{ noteId, updateBase64, title }`
  - Swift `handleAutoSave` updates database title directly
  - Posts `.notesDidChange` notification for UI refresh

- [x] 🟩 **2.5 Fix view identity for @State preservation**
  - Added `.id(note.id)` to NoteEditorView to reset @State when note changes
  - Fixed `onChange(of: note.id)` to not clear `newlyCreatedNoteId` for the new note
  - Increased delay for focus to 0.3s for first note creation

- [x] 🟩 **2.6 Skip "Untitled" title updates**
  - Modified handleAutoSave to skip title updates when title is "Untitled"
  - Prevents overwriting real titles with placeholder

- [x] 🟩 **2.7 Manual verification**
  - Create new note, verify H1 is first line ✓
  - Verify editor enters edit mode automatically ✓
  - Verify keyboard appears ✓
  - Verify title updates live as user types ✓
  - Verify content syncs to desktop ✓

- [x] 🟩 **2.8 Update PLAN.md with completion status**

**Ready for commit**

---

### 3. 🟩 Blue Border Around Editor

**Goal:** Remove or style the blue border that appears when editing

- [x] 🟩 **3.1 Identified as ProseMirror focus outline**

- [x] 🟩 **3.2 Added CSS to suppress the border**
  - Added `.ProseMirror { outline: none; }` to `build-ios-editor.mjs`
  - Added `.ProseMirror:focus { outline: none; }` for focus state
  - Rebuilt iOS editor bundle

- [x] 🟩 **3.3 Manual verification** - Border no longer appears ✓

- [x] 🟩 **3.4 Update PLAN.md with completion status**

**Ready for commit**

---

### 4. 🟧 Scribble Position Offset Fix - DEFERRED

**Goal:** Fix scribble input position being offset by line number

**Status: DEFERRED** - Moved to Deferred Items section. See notes there.

**Summary:** Investigation revealed this is a complex WebKit-level issue where UITextInput's coordinate-to-position mapping doesn't account for:

1. ProseMirror block boundaries (paragraph open/close)
2. Elements with different visual vs DOM length (inter-note links `[[uuid]]` rendered as titles, hashtags, etc.)

Simple marker injection approaches were attempted but cannot fully solve the problem when rendered content length differs from stored content length.

---

### 5. 🟩 Database Snapshots During Background Sync

**Goal:** Create snapshots as background sync processes notes

- [x] 🟩 **5.1 Write failing test for snapshot creation during sync**
  - Added `testBackgroundSyncSavesSnapshots` to `FeatureParityIntegrationTests.swift`
  - Added `testBackgroundSyncSkipsSnapshotForOpenNote` to verify skip behavior

- [x] 🟩 **5.2 Modify CRDTManager and BackgroundSyncService**
  - Added `loadNoteInfo(noteId:sdURL:sdId:saveSnapshot:)` overload to CRDTManager
  - Added private `saveSnapshotForNote()` helper method
  - Updated `BackgroundSyncService.syncNote()` to call with `saveSnapshot: true`
  - Snapshot saving is skipped if note is open in editor (`NoteEditorBridge.shared.currentNoteId`)

- [x] 🟩 **5.3 Tests pass**
  - Both snapshot tests pass
  - Snapshots are saved during sync for notes not open in editor
  - Snapshots are skipped when note is currently open in editor

- [x] 🟩 **5.4 Update PLAN.md with completion status**

**Ready for commit**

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

### Scribble Position Offset Fix (Task 4)

**Deferred on:** 2025-01-18

**Problem:** Apple Pencil Scribble input inserts text at wrong positions. The offset grows with document complexity.

**Root Cause Analysis:**

1. UITextInput (used by Scribble) calculates positions based on visual coordinates
2. It converts coordinates to character positions by counting DOM text content
3. ProseMirror positions include block boundaries that UITextInput doesn't count
4. Inter-note links, hashtags, and other elements have different visual vs DOM lengths
   - Example: `[[16aa8c1f-2914-422b-9648-a70615144504]]` (42 chars) renders as "Note Title" (10 chars)

**Attempted Fixes:**

- Added widget decorations with newline/ZWS characters at block boundaries
- Partially improved simple paragraphs but broke list items
- Cannot fix elements where visual length ≠ DOM length

**Potential Future Approaches:**

1. **Hit-testing approach**: Intercept beforeinput, use screen coordinates to calculate correct ProseMirror position
2. **Normalize DOM**: Ensure all content has same visual and DOM length (major architectural change)
3. **WebKit bug report**: May need to be fixed at the browser level
4. **Disable Scribble**: Last resort workaround

**References:**

- [TipTap #3493](https://github.com/ueberdosis/tiptap/issues/3493) - Similar position offset issues
- [ProseMirror iOS workarounds](https://github.com/ProseMirror/prosemirror/issues/1111)
- [WebKit WKContentViewInteraction.mm](https://github.com/WebKit/WebKit/blob/main/Source/WebKit/UIProcess/ios/WKContentViewInteraction.mm)

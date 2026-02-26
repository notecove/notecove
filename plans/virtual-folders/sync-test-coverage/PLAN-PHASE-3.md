# Phase 3: Note Sync Tests

**Status:** 🟩 Done

**Files:**

- Extend: `packages/desktop/e2e/note-sync.spec.ts`
- Extend: `packages/desktop/e2e/ios-desktop-note-sync.spec.ts`
- Infrastructure: `packages/desktop/e2e/utils/ios-simulator.ts` (added `simulateIOSSoftDeleteNote`, `simulateIOSMoveNote`, `loadExistingNoteDoc`)

## Existing Coverage (DO NOT DUPLICATE)

`note-sync.spec.ts` already tests:

- ✅ Sync note edits across two windows (multi-window, same instance)
- ✅ Record note activity when editing (single instance)
- ✅ Sync multiple consecutive edits between separate instances

`ios-desktop-note-sync.spec.ts` already tests:

- ✅ iOS creates note → desktop shows
- ✅ iOS edits note → desktop content updates
- ✅ Desktop creates note → CRDT files exist
- ✅ Desktop edits note → CRDT updated
- ✅ iOS moves note between folders → desktop syncs

## NEW Tests Added

### 3.1 Restart Persistence (added to `note-sync.spec.ts`) ✅

- create note with content → restart → note in list with title
- create note in folder → restart → note still in that folder
- delete note → restart → note not in list

### 3.2 Cross-Instance Per-Field (added to `note-sync.spec.ts`) ✅

- folderId: move note to folder on A → note appears in folder on B
- pinned: pin note on A → note pinned on B
- deleted: delete note on A → note disappears from B list
- restore: restore note on A → note reappears on B list
- permanent delete: permanent delete on A → note gone on B

### 3.3 iOS↔Desktop Missing Tests (added to `ios-desktop-note-sync.spec.ts`) ✅

- iOS deletes note → desktop removes from list
- desktop moves note → CRDT metadata.folderId updated
- desktop deletes note → CRDT metadata.deleted=true

### 3.4 UI Live Updates (added to `note-sync.spec.ts`) ✅

- delete note on A → B note list removes it WITHOUT reload

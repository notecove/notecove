# Feature Implementation Plan: Duplicate Note Attachments

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

When duplicating a note, copy its attachments to the new note's directory and rewrite media references in the CRDT document so the duplicate is fully independent from the original.

## Scope

- Initialize new note's directories on disk (`logs/`, `snapshots/`, `attachments/`)
- Copy co-located attachments (`notes_{noteId}_{attachmentId}` format only)
- Rewrite `imageId` attributes in `notecoveImage` nodes from `notes_{sourceNoteId}_{attachmentId}` to `notes_{newNoteId}_{attachmentId}`
- No snapshot copying (new note builds its own history)
- No legacy hash-based image handling

## Implementation Note

Within `handleDuplicateNote`, the new code integrates as follows:

1. Apply source state to new doc (existing)
2. Add "Copy of" prefix (existing)
3. **Rewrite media references** -- while doc is in memory, before persist
4. Initialize CRDT metadata (existing)
5. **Initialize directories on disk** -- requires `database.getStorageDir()` call
6. **Copy attachment files** -- after directories exist
7. Database upsert + broadcast (existing)

Import `parseMediaRef` / `createMediaRef` from sibling `./media-handlers` (no circular dep risk).

## Tasks

- [x] 🟩 **Step 1: Write failing tests for duplicate-with-attachments**
  - [x] 🟩 Test: duplicate note copies attachment files to new note directory
  - [x] 🟩 Test: duplicate note rewrites media references in CRDT content (`notes_{oldId}_X` → `notes_{newId}_X`)
  - [x] 🟩 Test: duplicate note initializes filesystem directories (logs, snapshots, attachments)
  - [x] 🟩 Test: duplicate note with no attachments still works (regression)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Implement all changes in handleDuplicateNote**
  - [x] 🟩 Add media reference rewriting: `rewriteMediaReferences()` helper using `parseMediaRef()`/`createMediaRef()`
  - [x] 🟩 Add `SyncDirectoryStructure.initializeNote(newNoteId)` call (with `database.getStorageDir()`)
  - [x] 🟩 Add attachment copying: `MediaStorage.listMedia()` on source, `saveMedia()` on target with same attachmentId
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Verify all tests pass, run CI**
  - [x] 🟩 Run targeted tests for note-edit-handlers (15/15 pass)
  - [x] 🟩 Run full CI suite (format, lint, typecheck, test all pass)
  - [x] 🟩 Update PLAN.md with final status

## Deferred Items

- None

## Design Compliance

- **ADR/storage/format-design.md**: Plan uses the co-located attachment structure (`{SD}/notes/{first}/{second}/{noteId}/attachments/`), creates directories via `initializeNote()`, and preserves attachmentId format
- **media-storage.ts**: Uses `MediaStorage.listMedia()`, `readMedia()`, `readMediaMetadata()`, and `saveMedia()` APIs as designed
- **media-handlers.ts**: Uses `parseMediaRef()` / `createMediaRef()` for reference string manipulation
- **sd-structure.ts**: Uses `SyncDirectoryStructure.initializeNote()` for directory creation, consistent with `handleCreateNote`

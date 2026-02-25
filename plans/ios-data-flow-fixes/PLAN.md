# iOS Data Flow ADR Fixes

**Overall Progress:** `95%` (remaining: manual testing)

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Plan Critique:** [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)

## Context

The newly written `ADR/architecture/data-flow.md` states: "The UI never reads from CRDT storage directly. The database is the read layer." An audit of the iOS codebase found **8 READ violations** where View code calls CRDTManager instead of querying the database, plus **9 WRITE operations** that need DB write-through to keep the cache fresh.

Desktop (v25) already has `comment_threads`, `comment_replies`, and `task_relationships` tables. iOS (v13) has only stubs. This work brings iOS into compliance with both the ADR and desktop's DB schema.

## Violations Being Fixed

### READ violations (UI reads from CRDT instead of DB)

| #   | Data Type     | View             | Method                    | Impact                                |
| --- | ------------- | ---------------- | ------------------------- | ------------------------------------- |
| 1-4 | Headings      | TipTapWebView    | 4 handler methods         | Full CRDT replay per autocomplete tap |
| 5-6 | Comments      | CommentPanelView | loadComments, loadReplies | Full CRDT replay to display comments  |
| 7   | Comments      | TaskDetailView   | loadCommentCount          | Full CRDT replay just to count        |
| 8   | Relationships | TaskDetailView   | loadRelationshipsFromCRDT | Full CRDT replay for IDs              |

### WRITE-through gaps (CRDT writes that don't update DB)

| #     | View                 | Method                                                             | Needs DB write-through                     |
| ----- | -------------------- | ------------------------------------------------------------------ | ------------------------------------------ |
| W1    | NoteEditorView:843   | `addCommentThread()`                                               | Insert into comment_threads                |
| W2    | TaskDetailView:734   | `addCommentThread()`                                               | Insert into comment_threads                |
| W3    | CommentPanelView:101 | `updateCommentThread()`                                            | Update comment_threads (resolve/unresolve) |
| W4    | CommentPanelView:117 | `deleteCommentThread()`                                            | Delete from comment_threads + replies      |
| W5    | CommentPanelView:309 | `addCommentReply()`                                                | Insert into comment_replies                |
| W6-W9 | TaskDetailView       | addBlocker, removeBlocker, addDiscoveredFrom, removeDiscoveredFrom | Update task_relationships                  |

## Tasks

Organized by data type for faster feedback loops — each type is fully implemented and testable before moving to the next.

### Part A: Headings (the original autocomplete bug) — COMPLETE

- [x] 🟩 **Step 1: Schema + records for headings**
- [x] 🟩 **Step 2: DB query methods for headings**
- [x] 🟩 **Step 3: Populate headings during sync/save paths**
- [x] 🟩 **Step 4: Switch heading handlers to DB reads (with CRDT fallback)**
- [x] 🟩 **Bonus: Autocomplete popup fixes** (dismiss, scroll, scroll-vs-tap)

### Part B: Comments — COMPLETE

- [x] 🟩 **Step 5: Schema + records for comments** (done in v14 migration)
- [x] 🟩 **Step 6: DB query methods for comments** (done in same pass)
- [x] 🟩 **Step 7: Populate comments during sync paths**
  - [x] 🟩 `syncCommentsToDatabase(noteId:dbManager:)` helper in CRDTManager+Comments.swift
  - [x] 🟩 Called from `saveSnapshotAndUpdateMetadata` (note sync)
  - [x] 🟩 Called from `saveTaskSnapshotAndUpdateMetadata` (task sync)
  - [x] 🟩 Called from `loadNoteInfo` (initial note load)
  - [x] 🟩 Conversion helpers: `threadToRecord`, `replyToRecord`, `recordToThread`, `recordToReply`
- [x] 🟩 **Step 8: Comment write-through (local CRDT writes → DB)**
  - [x] 🟩 `NoteEditorView.submitComment()` — constructs CommentThreadRecord, upserts to DB
  - [x] 🟩 `TaskDetailView.submitNewComment()` — same pattern
  - [x] 🟩 `CommentPanelView.resolveThread()` — constructs updated record directly (no CRDT re-read)
  - [x] 🟩 `CommentPanelView.deleteThread()` — deletes replies + thread from DB
  - [x] 🟩 `CommentThreadRow.submitReply()` — constructs CommentReplyRecord, upserts to DB
- [x] 🟩 **Step 9: Switch comment reads to DB**
  - [x] 🟩 `CommentPanelView.loadComments()` → reads from `DatabaseManager.getCommentThreads`, converts via `recordToThread`
  - [x] 🟩 `CommentThreadRow.loadReplies()` → reads from `DatabaseManager.getCommentReplies`, converts via `recordToReply`
  - [x] 🟩 `TaskDetailView.loadCommentCount()` → reads from `DatabaseManager.getCommentCount`

### Part C: Task Relationships — COMPLETE

- [x] 🟩 **Step 10: Schema + records** (done in v14 migration)
- [x] 🟩 **Step 11: DB query methods** (done in same pass)
- [x] 🟩 **Step 12: Populate relationships during sync + write-through**
  - [x] 🟩 `syncTaskRelationshipsToDatabase(taskId:dbManager:)` helper in CRDTManager+Tasks.swift
  - [x] 🟩 Called from `saveTaskSnapshotAndUpdateMetadata` (task sync)
  - [x] 🟩 `TaskDetailView.addBlocker()` — calls `syncRelationshipsToDb()` after CRDT write
  - [x] 🟩 `TaskDetailView.removeBlocker()` — same
  - [x] 🟩 `TaskDetailView.addDiscoveredFrom()` — same
  - [x] 🟩 `TaskDetailView.removeDiscoveredFrom()` — same
  - [x] 🟩 Note: relationship handlers are in TaskDetailView, not TipTapWebView (plan corrected)
- [x] 🟩 **Step 13: Switch relationship reads to DB**
  - [x] 🟩 `TaskDetailView.loadRelationshipsFromCRDT()` → renamed to `loadRelationships()`, reads from `DatabaseManager.getBlockerTaskIds/getDiscoveredFromTaskIds`

### Part D: Cleanup & Final Verification — COMPLETE (code), PENDING (manual testing)

- [x] 🟩 **Step 14: Verify no CRDT reads from Views**
  - [x] 🟩 `CRDTManager.extractHeadings` — only in `getHeadingsWithFallback` (intentional fallback for pre-migration notes, self-healing)
  - [x] 🟩 `CRDTManager.getCommentThreads/getReplies` — only in sync paths (syncCommentsToDatabase)
  - [x] 🟩 `CRDTManager.getTaskRelationships` — only in sync paths (syncTaskRelationshipsToDatabase)
  - [x] 🟩 Internal sync methods already have comments referencing ADR
- [x] 🟩 **Step 15: iOS build passes** (`xcodebuild` clean build)
- [ ] 🟥 **Step 15 (cont): Manual testing**
  - [ ] 🟥 Manual: autocomplete on long-history note is fast
  - [ ] 🟥 Manual: comments display correctly in CommentPanelView
  - [ ] 🟥 Manual: add/resolve/delete comments works
  - [ ] 🟥 Manual: task relationships display correctly in TaskDetailView
  - [ ] 🟥 Manual: add/remove blockers works
  - [ ] 🟥 Manual: comment count badge on TaskDetailView correct

## Design Compliance

| Document                                  | Status  | Notes                                                                             |
| ----------------------------------------- | ------- | --------------------------------------------------------------------------------- |
| `ADR/architecture/data-flow.md`           | Aligned | This is the ADR we're implementing                                                |
| `ADR/Storage_Implementation_Tenets.md`    | Aligned | Tenets #5 (cache in DB), #8 (UI reads from DB), #9 (sync updates DB + signals UI) |
| `ADR/storage/incremental-sync-pattern.md` | Aligned | Same pattern: extract during sync, cache in DB                                    |

## Deferred Items

- None

## Key Files

| File                                                             | Changes                                                                                                                       |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `packages/ios/NoteCove/Database/Schema.swift`                    | New records (CommentThreadRecord, CommentReplyRecord, TaskRelationshipRecord), updated NoteRecord, removed CommentRecord stub |
| `packages/ios/NoteCove/Database/DatabaseManager.swift`           | Migration v14, ~12 new query methods, `hasHeadingsJson()`                                                                     |
| `packages/ios/NoteCove/Views/TipTapWebView.swift`                | 4 heading handlers → DB with CRDT fallback                                                                                    |
| `packages/ios/NoteCove/Views/CommentPanelView.swift`             | Comments read from DB; write-through on resolve/delete/reply                                                                  |
| `packages/ios/NoteCove/Views/TaskDetailView.swift`               | Comment count + relationships from DB; write-through on all relationship + comment ops                                        |
| `packages/ios/NoteCove/Views/NoteEditorView.swift`               | Write-through for addCommentThread                                                                                            |
| `packages/ios/NoteCove/CRDT/CRDTManager+Comments.swift`          | `syncCommentsToDatabase()`, conversion helpers (threadToRecord, recordToThread, etc.)                                         |
| `packages/ios/NoteCove/CRDT/CRDTManager+Tasks.swift`             | `syncTaskRelationshipsToDatabase()` helper                                                                                    |
| `packages/ios/NoteCove/CRDT/CRDTManager+Snapshots.swift`         | Calls syncComments + syncRelationships during save/load                                                                       |
| `packages/shared/src/ios-editor/extensions/link-autocomplete.ts` | Popup dismiss fix, scroll support, scroll-vs-tap detection                                                                    |

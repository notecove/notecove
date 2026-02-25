# iOS Data Flow ADR Fixes

**Overall Progress:** `40%`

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

| #     | View                 | Method                                                                               | Needs DB write-through                     |
| ----- | -------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------ |
| W1    | NoteEditorView:843   | `addCommentThread()`                                                                 | Insert into comment_threads                |
| W2    | TaskDetailView:734   | `addCommentThread()`                                                                 | Insert into comment_threads                |
| W3    | CommentPanelView:101 | `updateCommentThread()`                                                              | Update comment_threads (resolve/unresolve) |
| W4    | CommentPanelView:117 | `deleteCommentThread()`                                                              | Delete from comment_threads + replies      |
| W5    | CommentPanelView:309 | `addCommentReply()`                                                                  | Insert into comment_replies                |
| W6-W9 | TipTapWebView        | addBlockingTask, removeBlockingTask, addDiscoveredFromTask, removeDiscoveredFromTask | Update task_relationships                  |

## Tasks

Organized by data type for faster feedback loops — each type is fully implemented and testable before moving to the next.

### Part A: Headings (the original autocomplete bug) — COMPLETE

- [x] 🟩 **Step 1: Schema + records for headings**
  - [x] 🟩 Add migration v14: `ALTER TABLE notes ADD COLUMN headings_json TEXT`
  - [x] 🟩 Update `NoteRecord` struct: add `headingsJson: String?` with CodingKey `headings_json`
  - [x] 🟩 Increment schema version to 14

- [x] 🟩 **Step 2: DB query methods for headings**
  - [x] 🟩 `getHeadingsForNote(id:) -> [HeadingInfo]` — parse headings_json
  - [x] 🟩 `upsertNoteHeadings(noteId:headingsJson:)` — lightweight UPDATE of just headings_json
  - [x] 🟩 `hasHeadingsJson(noteId:) -> Bool` — distinguishes NULL (never populated) from "[]" (no headings)

- [x] 🟩 **Step 3: Populate headings during sync/save paths**
  - [x] 🟩 `CRDTManager+Notes.swift`: added `extractHeadingsJson(noteId:)` helper for already-open docs
  - [x] 🟩 `CRDTManager+Snapshots.swift` `loadNoteInfo()` — extracts headings while CRDT doc is open
  - [x] 🟩 `CRDTManager+Snapshots.swift` `saveSnapshotAndUpdateMetadata` — extracts headings during save
  - [x] 🟩 `BackgroundSyncService.swift` note sync — includes headingsJson in NoteRecord
  - [x] 🟩 All NoteRecord creation sites updated with headingsJson parameter

- [x] 🟩 **Step 4: Switch heading handlers to DB reads (with CRDT fallback)**
  - [x] 🟩 Added `getHeadingsWithFallback(noteId:)` helper — tries DB first, falls back to CRDT extraction for pre-migration notes, caches result (distinguishes NULL vs "[]")
  - [x] 🟩 `handleGetHeadingsForNote` → uses fallback helper
  - [x] 🟩 `handleGetHeadingsForLinkSelection` → uses fallback helper
  - [x] 🟩 `handleHeadingTextRequest` → uses fallback helper
  - [x] 🟩 `handleSearchHeadingsForLink` → uses fallback helper
  - [x] 🟩 Build + test autocomplete on simulator — verified working

- [x] 🟩 **Bonus: Autocomplete popup fixes (discovered during testing)**
  - [x] 🟩 Fixed popup not dismissing after heading selection: added explicit `hidePopup()` calls in all terminal branches of `handleItemSelect`
  - [x] 🟩 Fixed popup not scrolling: removed `preventDefault()` from `touchstart` handler
  - [x] 🟩 Fixed scroll-triggers-selection: added touch movement tracking (>8px = scroll, not tap)

### Part B: Comments

- [x] 🟩 **Step 5: Schema + records for comments** (done in v14 migration with Step 1)
  - [x] 🟩 Migration v14: DROP stub `comment_threads`, CREATE full `comment_threads` table matching desktop schema
  - [x] 🟩 Migration v14: CREATE `comment_replies` table matching desktop schema
  - [x] 🟩 Remove stub `CommentRecord` from Schema.swift
  - [x] 🟩 Add `CommentThreadRecord` struct (full schema)
  - [x] 🟩 Add `CommentReplyRecord` struct

- [x] 🟩 **Step 6: DB query methods for comments** (done in same pass as Step 2)
  - [x] 🟩 `getCommentThreads(noteId:) -> [CommentThreadRecord]`
  - [x] 🟩 `getCommentReplies(threadId:) -> [CommentReplyRecord]`
  - [x] 🟩 `getCommentCount(noteId:) -> Int`
  - [x] 🟩 `upsertCommentThread(_:)`
  - [x] 🟩 `deleteCommentThread(id:)`
  - [x] 🟩 `deleteCommentThreadsForNote(noteId:)` — bulk delete for sync refresh
  - [x] 🟩 `upsertCommentReply(_:)`
  - [x] 🟩 `deleteCommentRepliesForThread(threadId:)`

- [ ] 🟥 **Step 7: Populate comments during sync paths**
  - [ ] 🟥 After loading a note/task CRDT state during sync, extract comments via bridge → write to DB
  - [ ] 🟥 BackgroundSyncService note sync path — extract + write comments
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 8: Comment write-through (local CRDT writes → DB)**
  - [ ] 🟥 `NoteEditorView.addCommentThread()` — after CRDT write, insert into comment_threads DB
  - [ ] 🟥 `TaskDetailView.addCommentThread()` — same
  - [ ] 🟥 `CommentPanelView.updateCommentThread()` (resolve/unresolve) — after CRDT write, update DB
  - [ ] 🟥 `CommentPanelView.deleteCommentThread()` — after CRDT write, delete from DB
  - [ ] 🟥 `CommentPanelView.addCommentReply()` — after CRDT write, insert into comment_replies DB
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 9: Switch comment reads to DB**
  - [ ] 🟥 `CommentPanelView.loadComments()` → `DatabaseManager.shared.getCommentThreads(noteId:)`
  - [ ] 🟥 `CommentPanelView.loadReplies()` → `DatabaseManager.shared.getCommentReplies(threadId:)`
  - [ ] 🟥 `TaskDetailView.loadCommentCount()` → `DatabaseManager.shared.getCommentCount(noteId:)`
  - [ ] 🟥 Build + test comments on simulator
  - [ ] 🟥 Update PLAN.md

### Part C: Task Relationships

- [x] 🟩 **Step 10: Schema + records for task relationships** (done in v14 migration with Step 1)
  - [x] 🟩 Migration v14: CREATE `task_relationships` table
  - [x] 🟩 Add `TaskRelationshipRecord` struct

- [x] 🟩 **Step 11: DB query methods for task relationships** (done in same pass as Step 2)
  - [x] 🟩 `getTaskRelationships(taskId:) -> (blockerIds: [String], discoveredFromIds: [String])`
  - [x] 🟩 `syncTaskRelationships(taskId:blockerIds:discoveredFromIds:)` — clear + reinsert

- [ ] 🟥 **Step 12: Populate relationships during sync + write-through**
  - [ ] 🟥 During task sync, after loading CRDT state, extract relationships → `syncTaskRelationships()`
  - [ ] 🟥 TipTapWebView `addBlockingTask` handler — after CRDT write, update DB
  - [ ] 🟥 TipTapWebView `removeBlockingTask` handler — after CRDT write, update DB
  - [ ] 🟥 TipTapWebView `addDiscoveredFromTask` handler — after CRDT write, update DB
  - [ ] 🟥 TipTapWebView `removeDiscoveredFromTask` handler — after CRDT write, update DB
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 13: Switch relationship reads to DB**
  - [ ] 🟥 `TaskDetailView.loadRelationshipsFromCRDT()` → rename to `loadRelationships()`, query DB
  - [ ] 🟥 Build + test on simulator
  - [ ] 🟥 Update PLAN.md

### Part D: Cleanup & Final Verification

- [ ] 🟥 **Step 14: Remove/deprecate direct CRDT read methods from View layer**
  - [ ] 🟥 Verify `CRDTManager.extractHeadings(noteId:)` is only used in sync paths now
  - [ ] 🟥 Verify `CRDTManager.getCommentThreads/getReplies` only used in sync paths
  - [ ] 🟥 Verify `CRDTManager.getTaskRelationships` only used in sync paths
  - [ ] 🟥 Add `// Internal: called during sync only, not from Views` comments
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Step 15: iOS build + manual testing**
  - [ ] 🟥 iOS build passes (`xcodebuild`)
  - [ ] 🟥 Manual: autocomplete on long-history note is fast
  - [ ] 🟥 Manual: comments display correctly in CommentPanelView
  - [ ] 🟥 Manual: add/resolve/delete comments works
  - [ ] 🟥 Manual: task relationships display correctly in TaskDetailView
  - [ ] 🟥 Manual: add/remove blockers works
  - [ ] 🟥 Manual: comment count badge on TaskDetailView correct
  - [ ] 🟥 Update PLAN.md with final status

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
| `packages/ios/NoteCove/Database/DatabaseManager.swift`           | Migration v14 (headings_json + comment tables + task_relationships), ~12 new query methods, `hasHeadingsJson()`               |
| `packages/ios/NoteCove/Views/TipTapWebView.swift`                | Switch 4 heading handlers to DB reads with CRDT fallback; add DB write-through for 4 relationship handlers                    |
| `packages/ios/NoteCove/Views/CommentPanelView.swift`             | Switch 2 comment reads to DB; add DB write-through for 3 comment write operations                                             |
| `packages/ios/NoteCove/Views/TaskDetailView.swift`               | Switch comment count + relationships to DB reads; add write-through for addCommentThread                                      |
| `packages/ios/NoteCove/Views/NoteEditorView.swift`               | Add DB write-through for addCommentThread                                                                                     |
| `packages/ios/NoteCove/CRDT/CRDTManager+Notes.swift`             | `extractHeadingsJson()` helper, populate headings_json during loadNoteInfo()                                                  |
| `packages/ios/NoteCove/CRDT/CRDTManager+Tasks.swift`             | Populate relationships during task sync                                                                                       |
| `packages/ios/NoteCove/Storage/BackgroundSyncService.swift`      | Populate headings + comments during background sync                                                                           |
| `packages/shared/src/ios-editor/extensions/link-autocomplete.ts` | Popup dismiss fix, scroll support, scroll-vs-tap detection                                                                    |

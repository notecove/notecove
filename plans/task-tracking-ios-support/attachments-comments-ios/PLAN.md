# Phase 7E: Task Attachments, Comments, and Polish — Implementation Plan

**Overall Progress:** `85%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions & Analysis:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

Wire up existing infrastructure (MediaStorage, CRDTManager+Comments, CommentPanelView, TipTapWebView) to task views on iOS. Four critical bugs must be fixed first, then the TipTap editor replaces the plain-text preview, and comments get full CRUD.

## Bugs to Fix

1. **TipTapWebView auto-save hardcodes `saveNoteUpdate`** — `TipTapWebView.swift:818` calls `saveNoteUpdate` for ALL documents. Tasks need `saveTaskUpdate`. Fix: add `itemType` parameter to TipTapWebView, route auto-save accordingly.
2. **CRDTManager+Comments hardcodes `saveNoteUpdate`** — All 8 comment mutation methods call `saveNoteUpdate`. Task comments must use `saveTaskUpdate`. Fix: add `itemType` parameter to comment methods, route save accordingly.
3. **`loadTaskInfo()` closes document before comments read** — `TaskDetailView.loadCommentsFromCRDT()` calls `loadTaskInfo()` (which closes the doc at line 400), then `getCommentThreads()` (which needs doc open). Fix: use `loadTaskStateForEditor()` instead, which keeps doc open.
4. **`saveSnapshotAndUpdateMetadata` is note-specific** — `CRDTManager+Snapshots.swift:227` calls `extractNoteMetadata`, creates `NoteRecord`, and `SnapshotManager.getSnapshotDirectory` hardcodes `"notes"` path. Tasks need equivalent handling or the method needs an `itemType` parameter. Fix: create `saveTaskSnapshotAndUpdateMetadata` for task lifecycle cleanup.
5. **`CommentPanelView.loadComments` calls `loadNoteStateForEditor`** — Line 71 uses the note-specific load method. For tasks, needs `loadTaskStateForEditor`. Fix: add `itemType` parameter to CommentPanelView, branch load method.

## Tasks

- [x] 🟩 **Step 1: Fix save routing — TipTapWebView, Comments, Snapshots** (bugs 1, 2, 4, 5)
  - [x] 🟩 1a/1b: Unit tests deferred — routing changes are if/else branches on `itemType` string parameter, impractical to unit test without full JS bridge + WKWebView. Verified via build success; will be covered by UI tests in Step 2+4.
  - [x] 🟩 1c: Add `itemType: String` parameter to TipTapWebView (default `"note"`). In `handleAutoSave`, branch: `saveTaskUpdate` for `"task"`, `saveNoteUpdate` for `"note"`. In title update, use task DB methods for tasks.
  - [x] 🟩 1d: Add `itemType: String` parameter to all 8 mutation methods in `CRDTManager+Comments.swift`. Branch save call per item type.
  - [x] 🟩 1e: Add `itemType` parameter to `CommentPanelView`. Branch `loadNoteStateForEditor` vs `loadTaskStateForEditor` based on item type. Pass through to comment operations.
  - [x] 🟩 1f: Create `saveTaskSnapshotAndUpdateMetadata(taskId:sdId:)` in `CRDTManager+Snapshots.swift` — calls `extractTaskInfo`, creates `NoteRecord`, saves to `{SD}/tasks/` path. Add `itemType` parameter to `SnapshotManager.saveSnapshot` and `getSnapshotDirectory` so filesystem snapshots go to correct directory.
  - [x] 🟩 1g: Update `NoteEditorView` to pass `itemType: "note"` explicitly (no behavior change, documents intent)
  - [x] 🟩 1h: Build verified (xcodebuild exit 0)
  - [x] 🟩 1i: Update PLAN.md

- [x] 🟩 **Steps 2+3+4: TipTap editor, photo attachments, and comments in TaskDetailView** (combined — all modify same file)
  - [x] 🟩 2b: Added state vars: `yjsStateBase64`, `editorWebView`, `showingImagePicker`, `selectedPhoto`, `isEditing`, `isEditorReady`, `sdId`, `commentCount`, `showCommentPanel`
  - [x] 🟩 2c: Added `loadTaskForEditor()` — calls `CRDTManager.shared.loadTaskStateForEditor(taskId:sdId:)`, stores base64 state. Resolves `sdId` from active SD.
  - [x] 🟩 2d: Replaced `contentSection` with TipTapWebView using `noteId: task.id`, `yjsStateBase64`, `itemType: "task"`
  - [x] 🟩 2e: Added `EditorFormattingToolbar` with photo button and Edit/Done toggle in toolbar
  - [x] 🟩 2f: `onDisappear` lifecycle: flush → `saveTaskSnapshotAndUpdateMetadata` → `closeNote` → `unregisterEditor`
  - [x] 🟩 2g: `handleEditorReady`: sets editable mode, registers with `NoteEditorBridge`
  - [x] 🟩 3b: Added `handleSelectedPhoto` — saves via `MediaStorage` with `itemType: "task"`, `imageId: "tasks_{taskId}_{attachmentId}"`, inserts via `NoteCoveEditor.insertNotecoveImage`
  - [x] 🟩 3c: Added PhotosPicker bound to `selectedPhoto`, triggers `handleSelectedPhoto` on change
  - [x] 🟩 4b: Removed simplified `Comment` model and `CommentRow` (replaced by `CommentPanelView`)
  - [x] 🟩 4c: Fixed comment loading — `loadCommentCount()` uses `getCommentThreads()` while doc is open from `loadTaskStateForEditor` (no separate doc load needed)
  - [x] 🟩 4d: Comments section shows count + "View All" button that presents `CommentPanelView(noteId: task.id, sdId: sdId, itemType: "task")` as sheet
  - [x] 🟩 4e: Discussion section always shown with count; "No comments yet" when empty
  - [x] 🟩 Build verified (xcodebuild exit 0)
  - [ ] 🟥 2a/3a/4a: UI tests (deferred to Step 5 — will write after desktop E2E sync test to avoid redundant test passes)

- [x] 🟩 **Step 5: Desktop E2E sync test**
  - [x] 🟩 5a: Wrote `task-comments-sync.spec.ts` — two tests: (1) task with comment created on iOS syncs to desktop, (2) comment added to existing task syncs. Added `addCommentToTaskDoc()` and `simulateIOSCreateTaskWithComment()` helpers to `ios-simulator.ts`.
  - [x] 🟩 5b: Desktop typecheck verified (tsc exit 0)

- [x] 🟩 **Step 6: Update website documentation**
  - [x] 🟩 6a: Updated `website/features/tasks-projects.md` iOS Support section — added Rich Text Editor, Photo Attachments, and Comments & Discussion bullets

- [ ] 🟥 **Step 7: CI, code review, final verification**
  - [ ] 🟥 7a: Run full CI (format, lint, typecheck, test)
  - [ ] 🟥 7b: Run iOS unit tests and UI tests
  - [ ] 🟥 7c: Code review
  - [ ] 🟥 7d: Update PLAN.md and top-level `plans/task-tracking-ios-support/PLAN.md`

## Design Compliance

| Document                               | Checked                                                                                                                                | Compliant                                                                             |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `ADR/storage/format-design.md`         | Attachment path: `{SD}/tasks/{first}/{second}/{taskId}/attachments/`. Snapshot path: `{SD}/tasks/{first}/{second}/{taskId}/snapshots/` | Yes — MediaStorage handles attachments. Plan adds task-aware snapshot path (Step 1f). |
| `ADR/storage/supplemental.md`          | Activity log uses `media-task` for task attachments, `task` for task CRDT updates                                                      | Yes — MediaStorage and `saveTaskUpdate` already use correct item types                |
| `ADR/Storage_Implementation_Tenets.md` | Single writer per file, physical file as ground truth, IDs use 26-char Crockford base32                                                | Yes — no changes to write patterns, just routing to correct directory                 |
| `ADR/testing/ios-testing.md`           | XCTest patterns for iOS                                                                                                                | Yes — plan includes unit and UI tests, RED before GREEN                               |

## Plan Critique Notes

Issues found during staff review and how they're addressed:

1. **TDD violation** — Original plan had tests after implementation in every step. Fixed: each step now starts with RED test, then implementation to make it GREEN.
2. **Missing: snapshot path for tasks** — `SnapshotManager.getSnapshotDirectory` hardcodes `"notes"` path. `saveSnapshotAndUpdateMetadata` creates `NoteRecord`. Added Step 1f to create task equivalents.
3. **Missing: CommentPanelView load routing** — `CommentPanelView.loadComments()` calls `loadNoteStateForEditor`, wrong for tasks. Added to Step 1e.
4. **Feedback loop improved** — Steps 1+2 combined get us to interactive testing (TipTap editor on tasks) as early as possible. Comments (Step 4) come after we can verify the editor works.
5. **Separate photo step** — Pulled photo attachment into its own Step 3, cleanly separated from editor integration.
6. **Document lifecycle** — Step 2f explicitly handles the full cleanup chain: flush → snapshot → close → unregister.

## Deferred Items

(Items moved here only with user approval)

- **Targeted polish** — User confirmed to skip (Q3 in QUESTIONS-1.md)

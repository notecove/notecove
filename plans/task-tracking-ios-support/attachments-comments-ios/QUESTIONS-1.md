# Questions — Phase 7E: Task Attachments, Comments, and Polish

## Critical Bugs Found During Analysis

### Bug 1: Comment persistence writes to wrong directory for tasks

All comment operations in `CRDTManager+Comments.swift` call `saveNoteUpdate(noteId:updateBase64:)` which writes to `{SD}/notes/{first}/{second}/{id}/logs/`. When comments are added to tasks (passing `taskId` as `noteId`), the CRDT update is written to the notes directory instead of `{SD}/tasks/{first}/{second}/{id}/logs/`.

**Impact**: Task comments written from iOS would not be found when the task is loaded (which reads from the tasks directory). Desktop would not see iOS task comments.

**Fix needed**: Comment operations need an `itemType` parameter (or separate `saveCommentUpdate` method) to route to the correct save path.

### Bug 2: `loadTaskInfo()` closes document before comments are read

In `TaskDetailView.loadCommentsFromCRDT()` (line 556), `loadTaskInfo()` is called to open the task document, but it closes the document at line 400 (`closeNote`). The subsequent `getCommentThreads(noteId: task.id)` then fails because the document is closed.

**Impact**: Task comments never display (or only display from DB fallback which may be stale/empty).

**Fix needed**: Either keep the document open for comment reading, or use a combined load-and-read approach.

## Questions

### Q1: Task content editing — full TipTap editor or read-only?

TaskDetailView currently shows a plain text `contentPreview`. Should we:

- **Option A**: Add a full TipTap editor (like NoteEditorView) for rich text editing of task descriptions, including inline image insertion?
- **Option B**: Keep the description as read-only text preview on the detail view, but add a separate "Edit" action that opens a TipTap editor?
- **Option C**: Keep description read-only. Only add attachments as a separate grid/list below the description (not inline in content)?

This matters because inline image insertion (options A/B) requires TipTapWebView integration, while option C only needs a photo picker + MediaStorage + a thumbnail grid.

it should match desktop, which uses a full tiptap editor

### Q2: Attachment display format

For showing existing attachments on tasks, should we:

- **Option A**: Thumbnail grid below the description section (simple, doesn't require TipTap)
- **Option B**: Attachments are displayed inline within the TipTap content editor (same as notes)
- **Option C**: Both — inline in editor when editing, grid when viewing

B same as notes

### Q3: Scope of "targeted polish"

The prompt says to include "targeted polish needed for these features." Does this mean:

- Loading states specific to attachment/comment operations
- Error toasts for failed attachment uploads or comment saves
- Anything else?

I don't remember what targeted polish meant, so we can skip it

## Relevant Design Documents

1. **`ADR/storage/format-design.md`** — Attachment directory structure: `{SD}/tasks/{first}/{second}/{taskId}/attachments/`
2. **`ADR/storage/supplemental.md`** — Attachment metadata format (`.meta.json`), activity log item types (`media-task`, `media-note`)
3. **`ADR/Storage_Implementation_Tenets.md`** — Physical file existence is ground truth, single writer per file, sharded paths
4. **`ADR/testing/README.md`** — Testing strategies catalog (unit-tests, e2e-playwright, ios-testing)

## Verification Strategy

This feature involves:

- ✅ **CRDT/sync operations** — Comment persistence fix changes which directory updates are written to
- ✅ **iOS-specific** — All changes are in iOS Swift code
- ✅ **Primarily UI** — Attachment display and comment interaction
- ❌ **Does NOT change storage format** — Uses existing attachment/comment infrastructure
- ❌ **Does NOT add cross-machine scenarios** — Uses existing sync mechanisms

### Recommended Strategies

1. **iOS Unit Tests (XCTest)** — Test comment save routing (saveNoteUpdate vs saveTaskUpdate), test MediaStorage with `itemType: "task"`, test attachment listing
2. **iOS UI Tests (XCUITest)** — Test adding photo to task, test comment add/reply/delete, test attachment display
3. **Desktop E2E (Playwright)** — Test that task comments created via iOS simulator appear on desktop (validates correct persistence path)

Reference: `ADR/testing/README.md` for patterns.

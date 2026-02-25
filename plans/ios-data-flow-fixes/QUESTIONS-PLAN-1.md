# Plan Critique

## Ordering Issues

### Problem: Phase 4 (switch Views to DB reads) depends on Phase 3 (populate DB), but we can't test Phase 3 in isolation easily

**Current order**: Schema → Query methods → Populate sync → Switch views → Cleanup

This is correct — you can't switch views to read from DB until the DB is populated. And you can't populate until the schema and methods exist. **No ordering fix needed.**

### Problem: Comment WRITE paths also need DB updates (not just reads)

The plan focuses on READ violations, but CommentPanelView and TaskDetailView also have WRITE operations that call CRDTManager:

- `NoteEditorView:843` — `addCommentThread()` (creates new thread)
- `TaskDetailView:734` — `addCommentThread()` (creates thread on task)
- `CommentPanelView:101` — `updateCommentThread()` (resolve/unresolve)
- `CommentPanelView:117` — `deleteCommentThread()`
- `CommentPanelView:309` — `addCommentReply()`

These writes go to CRDT (correct per ADR), but currently the views refresh by re-reading CRDT (`loadComments()` which calls `getCommentThreads()`). After Phase 4, `loadComments()` will read from DB. So the CRDT write path **must also update the DB** for the view to see the change.

**Fix needed in plan**: Step 4 should explicitly include "after each CRDT write, update DB" for all 5 comment write operations. This is the write-through pattern.

Similarly for task relationships — `addBlockingTask`, `removeBlockingTask`, `addDiscoveredFromTask`, `removeDiscoveredFromTask` in TipTapWebView need to update `task_relationships` table after the CRDT write.

### Problem: Step 3 (headings) autosave path needs more detail

"In note save/autosave path (TipTapWebView) — update headings after edit" is vague. The current note save on iOS works by:

1. TipTapWebView receives content changes
2. CRDTManager applies CRDT updates
3. `updateNoteModifiedTimestamp()` is called (lightweight, no full re-extract)

After our fix, we need headings to update when the user edits. Two options:

- (a) Extract headings from CRDT after every save — but the doc is already open in the editor, so no replay cost
- (b) Have the JS editor extract headings and send them to Swift via postToSwift — avoids CRDT entirely

Option (b) is better per the ADR but more work. Option (a) is acceptable because the doc is already loaded (no replay).

## Feedback Loop

**Good**: Headings (Steps 1-3-6) can be tested end-to-end before tackling comments. This gets the autocomplete fix (the original bug) working first.

**Suggestion**: Consider implementing and testing each data type fully before moving to the next, rather than doing all schema → all query methods → all population → all view switches. This would be:

1. Schema + queries + population + view switch for **headings** → test
2. Same for **comments** → test
3. Same for **task relationships** → test

This gives faster feedback loops and lets us catch issues earlier.

## TDD Compliance

**Violation**: The plan has no explicit test steps. Per CLAUDE.md, tests should be written BEFORE implementation. For iOS Swift changes, this means XCTest tests for:

- DB migration creates correct tables/columns
- Query methods return expected data
- Heading JSON serialization/deserialization

However, many of these are integration-level (DB + CRDT) and the iOS test infrastructure may not support all of them easily. The plan should at minimum have test steps for the DB layer.

## Missing Items

1. **Comment write-through** (discussed above) — 5 write operations need DB updates
2. **Task relationship write-through** — 4 TipTapWebView handlers need DB updates
3. **Existing `CommentRecord` stub removal** — the plan mentions dropping the stub table but should also explicitly remove the `CommentRecord` struct from Schema.swift
4. **GRDB observation** — CommentPanelView and TaskDetailView currently use `@State` + manual refresh. After switching to DB reads, should they use GRDB `ValueObservation` for reactive updates? This would be the ideal pattern per the ADR ("DB updates trigger reactive UI") but may be out of scope.

## Risk Assessment

- **Low risk**: Headings cache — simple JSON column, well-understood data
- **Medium risk**: Comment tables — desktop schema exists but iOS comment UI has additional operations (resolve, delete) that need write-through
- **Medium risk**: Task relationships — desktop schema exists, fewer operations

## Design Compliance

| Document                                  | Status  | Notes                                                |
| ----------------------------------------- | ------- | ---------------------------------------------------- |
| `ADR/architecture/data-flow.md`           | Aligned | This is the ADR we're implementing                   |
| `ADR/Storage_Implementation_Tenets.md`    | Aligned | Tenets #5, #8, #9 addressed                          |
| `ADR/storage/incremental-sync-pattern.md` | Aligned | Headings extraction during sync follows same pattern |

# Questions - Phase 1

## Relevant Design Documents

- `ADR/architecture/data-flow.md` — The ADR we just wrote. Primary reference.
- `ADR/Storage_Implementation_Tenets.md` — Tenets #5 (cache CRDT snapshots in DB), #8 (UI reads from DB only), #9 (sync updates DB + signals UI)
- `ADR/storage/incremental-sync-pattern.md` — Documents the exact same anti-pattern (full CRDT replay) that we're fixing here, but for note loading. Our fix follows the same approach.
- `ADR/storage/startup-sync-strategy.md` — "DB cache is trusted for display"

## Audit Results

**8 violations found** across 3 view files, grouped by data type:

### Headings (4 violations — all in TipTapWebView.swift)

| #   | Method                              | Line  | What it does                               | Impact                         |
| --- | ----------------------------------- | ----- | ------------------------------------------ | ------------------------------ |
| 1   | `handleGetHeadingsForNote`          | ~883  | Autocomplete heading fetch (promise-based) | Full CRDT replay per note tap  |
| 2   | `handleGetHeadingsForLinkSelection` | ~732  | Link selection heading fetch (callback)    | Full CRDT replay               |
| 3   | `handleHeadingTextRequest`          | ~710  | Get single heading text for link display   | Full CRDT replay for 1 heading |
| 4   | `handleSearchHeadingsForLink`       | ~1058 | Search headings for link widget            | Full CRDT replay               |

### Comments (3 violations)

| #   | Method             | File:Line            | What it does                              |
| --- | ------------------ | -------------------- | ----------------------------------------- |
| 5   | `loadComments`     | CommentPanelView:80  | Load all comment threads from CRDT        |
| 6   | `loadReplies`      | CommentPanelView:287 | Load comment replies from CRDT            |
| 7   | `loadCommentCount` | TaskDetailView:709   | Count comment threads (loads entire CRDT) |

### Task Relationships (1 violation)

| #   | Method                      | File:Line          | What it does                           |
| --- | --------------------------- | ------------------ | -------------------------------------- |
| 8   | `loadRelationshipsFromCRDT` | TaskDetailView:755 | Get blocker + discovered-from task IDs |

## Current DB State

- **Headings**: No column. NoteRecord has `contentPreview` and `contentText` only.
- **Comments**: Stub `CommentRecord` with minimal fields. No `comment_threads` or `comment_replies` tables with full data.
- **Task relationships**: `TaskRecord` has `blockerCount`/`discoveredFromCount` (integers) but not the actual IDs.

## Questions for User

### 1. Scope: Comments

The comment system violations (#5, #6, #7) require substantial DB schema work — full `comment_threads` and `comment_replies` tables with anchors, author info, content, reactions, etc. This is a large piece of work that touches sync infrastructure.

**I'm considering deferring the comment violations because:**

- Comments are marked as "stub - not yet fully implemented in iOS" in Schema.swift
- The full comment DB schema requires its own feature/migration
- Fixing comments properly requires the sync path to populate comment tables, which is a significant change

Is deferring the 3 comment violations acceptable? We'd document them as known violations with a TODO.

Do not defer, let's get this right; today.

### 2. Scope: Task Relationships

The task relationship violation (#8) requires either:

- (a) A new `task_relationships` table (normalized) — `task_id, related_task_id, type`
- (b) JSON columns on TaskRecord — `blocker_ids_json`, `discovered_from_ids_json`

Option (b) is simpler and matches the `headings_json` pattern. The existing `blockerCount`/`discoveredFromCount` would stay for list views; the JSON columns add the actual IDs for detail views.

Should I include this in scope, or defer it too?

include this in scope, but do it with option a.

### 3. Desktop Schema Compatibility

Current iOS schema version is 13. Adding `headings_json` to notes would be v14 (or v13 if we renumber — but that seems risky). Does desktop also need this column, or is iOS-only fine since desktop has its own heading extraction that works fine (docs stay in memory)?

Please look and find out.

## Verification Strategy

This feature:

- Changes storage/DB schema (iOS only)
- Affects iOS sync paths (where headings get populated)
- Does NOT change CRDT structure
- Does NOT affect cross-machine scenarios
- Is primarily an iOS performance fix

### Suggested Strategies

| Strategy           | Rationale                                                 | Reference                                           |
| ------------------ | --------------------------------------------------------- | --------------------------------------------------- |
| iOS XCTest         | DB migration tests, heading extraction/caching tests      | `ADR/testing/ios-testing.md`                        |
| Manual iOS testing | Verify autocomplete performance on note with long history | Cannot automate CRDT replay timing in XCTest easily |

### What We Can Automate

- DB migration v14 creates `headings_json` column
- `getHeadingsForNote()` DB query returns correct data
- Heading JSON is populated during note upsert
- Heading JSON is populated during background sync

### What Requires Manual Verification

- Autocomplete popup performance improvement on a note with long edit history (the original bug)
- Heading data stays fresh after edits and syncs

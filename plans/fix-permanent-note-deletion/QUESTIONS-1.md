# Questions - Fix Permanent Note/Item Deletion

## Bugs Found

I found a cluster of related bugs. Here's the full picture:

### Bug 1: Desktop - Wrong filesystem path (no sharding)

**File**: `packages/desktop/src/main/ipc/handlers/note-handlers.ts:536`

```typescript
const noteDir = path.join(sd.path, 'notes', noteId);
```

This constructs `{SD}/notes/{noteId}` but notes are stored at `{SD}/notes/{first}/{second}/{noteId}/` (two-level sharding). Since `fs.rm()` is called with `force: true`, it silently succeeds without deleting anything. This is the primary bug causing your observation.

### Bug 2: Desktop - Tasks use wrong directory

Even when `permanentlyDeleteNote` detects a task (line 510: `const itemType = task ? 'task' : 'note'`), it still tries to delete from `{SD}/notes/{noteId}` instead of `{SD}/tasks/{first}/{second}/{taskId}/`. Tasks files are never cleaned up.

### Bug 3: Desktop - `emptyTrash` excludes tasks

`getDeletedNotes()` in `note-repository.ts:233` has SQL: `WHERE notes.deleted = 1 ... AND tasks.note_id IS NULL` — this intentionally filters out deleted tasks. So emptying trash never touches tasks.

### Bug 4: Desktop - No permanent delete for tasks

`task-handlers.ts` `handleDeleteTask` only does soft delete (`UPDATE notes SET deleted = 1`). There's no `task:permanentDelete` IPC handler and no path for permanently deleting task SD files.

### Bug 5: Desktop - `autoCleanupDeletedNotes` includes tasks but deletes wrong paths

The SQL `SELECT id FROM notes WHERE deleted = 1 AND modified < ?` does include tasks (no LEFT JOIN filter), but then calls `permanentlyDeleteNote` which has bugs 1 & 2.

### Bug 6: Desktop - `DeletionSync` skips non-note items

`deletion-sync.ts:338`: `if (itemType !== 'note') { continue; }` — task/project deletions from other instances are silently dropped during sync.

### Bug 7: Desktop - Remote task deletion only soft-deletes

In `sd-watcher-callbacks.ts:833`, even if deletion sync reached the task handler, it only calls `taskRepo.deleteTask()` (soft delete, `deleted=1`) — not a permanent delete with file cleanup.

### Bug 8: Diagnostics manager uses unsharded paths too

`diagnostics-manager.ts:490,539`: Same `path.join(sd.path, 'notes', noteId)` pattern.

### Bug 9 (iOS): Legacy deletion log format

iOS `CRDTManager.swift:3079` writes `{noteId}|{timestamp}` (legacy format) instead of `{itemType}|{itemId}|{timestamp}|{vectorClock}` (new format). A separate `DeletionLogger.swift` with the correct format exists but isn't used by CRDTManager.

## Relevant Design Documents

- `ADR/storage/format-design.md` — SD directory structure with sharding rules
- `ADR/storage/supplemental.md` — Platform implementation details
- `ADR/storage/sync-coordination.md` — Activity/deletion log formats
- `packages/shared/src/utils/sharding.ts` — Sharding utility (`getShardedPath`)
- `packages/shared/src/storage/sd-structure.ts` — `SyncDirectoryStructure` class with correct path methods

## Questions

### Q1: Scope of this fix

The minimum fix is Bug 1 (use sharded paths for note deletion on desktop). But the full list above shows a larger gap where tasks and cross-instance sync are also broken. You said the general principle should apply to any high-cardinality item. Should I fix all 9 bugs in this branch, or should I scope it to desktop note + task permanent deletion (bugs 1-5, 8)?

Specifically:

- **Bug 6 & 7** (DeletionSync for tasks): This is deletion _sync_ across instances, not local deletion. Fix now or defer?
- **Bug 9** (iOS legacy format): This is iOS-only. Fix now or defer to an iOS branch?

fix all of them

### Q2: Task permanent deletion UX

Right now tasks have no permanent deletion path at all. When you delete a task, it's soft-deleted but there's no "recently deleted tasks" UI or "empty trash" for tasks. Should I:

- (a) Make tasks flow through the existing note trash/empty-trash/auto-cleanup machinery (they're already in the `notes` table)?
- (b) Create a separate `task:permanentDelete` handler?
- (c) Just fix auto-cleanup to correctly clean up tasks after 30 days (no UI for manual permanent delete)?

option a

### Q3: Legacy media in `{SD}/media/`

Old-format media is stored as `{SD}/media/{hash}.{ext}` (separate from note directories). When permanently deleting a note, should we also try to GC these old media files? Or is that a separate concern? (New-format attachments are co-located in the note directory and will be deleted with it.)

This is legacy and can be ignored. Clean up the fact that /media exists (existed) while we're here.

### Q4: Website documentation

This is a bug fix, not a new feature. I don't think it warrants website documentation changes. Agree?

agree

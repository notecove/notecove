# Fix Permanent Note/Item Deletion

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

Permanent deletion only removes database records, leaving orphaned files in the SD. The root cause is that `permanentlyDeleteNote()` constructs an unsharded path (`{SD}/notes/{noteId}`) instead of the correct sharded path (`{SD}/notes/{first}/{second}/{noteId}/`). With `force: true`, `fs.rm()` silently "succeeds" on the non-existent directory. Additional bugs affect tasks, deletion sync, iOS, and diagnostics.

## Tasks

- [x] 🟩 **Step 1: Write failing tests for sharded path deletion (desktop)**
  - [x] 🟩 Add test that verifies `permanentlyDeleteNote` targets `{SD}/notes/{first}/{second}/{noteId}/`
  - [x] 🟩 Add test that verifies task deletion targets `{SD}/tasks/{first}/{second}/{taskId}/`
  - [x] 🟩 Verify tests fail with current code
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Fix sharded path deletion in `permanentlyDeleteNote` (Bugs 1 & 2)**
  - [x] 🟩 Import `getShardedPath` from `@notecove/shared`
  - [x] 🟩 Use `getShardedPath('notes', noteId)` for notes, `getShardedPath('tasks', noteId)` for tasks
  - [x] 🟩 Clean up `note_sync_state` during permanent delete (no FK cascade, currently orphaned)
  - [x] 🟩 Clean up `task_sync_state` during permanent delete for tasks (added `deleteTaskSyncState` method)
  - [x] 🟩 Verify Step 1 tests pass
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Write failing tests for task inclusion in trash flow (desktop)**
  - [x] 🟩 Add test that `emptyTrash` permanently deletes tasks (not just notes)
  - [x] 🟩 `autoCleanupDeletedNotes` already returns all deleted items (no `tasks.note_id IS NULL` filter) — no additional test needed
  - [x] 🟩 Verify tests fail with current code
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4: Fix task permanent deletion through trash (Bugs 3, 4, 5)**
  - [x] 🟩 Add `getDeletedTasks(sdId?)` to task-repository that returns soft-deleted tasks
  - [x] 🟩 Update `handleEmptyTrash` to also query and permanently delete tasks
  - [x] 🟩 Added `getDeletedTasks` to default mock in test-utils.ts
  - [x] 🟩 Verify Step 3 tests pass (24/24 passing)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 5: Write failing tests for deletion sync handling non-note items**
  - [x] 🟩 Added test "should process all item types including tasks, folders, and projects" — verifies all 4 item types call `processRemoteDeletion`
  - [x] 🟩 Added test "should track processed non-note items to avoid reprocessing" — verifies tracking and idempotency
  - [x] 🟩 Replaced old "should skip non-note items" test (which validated the bug)
  - [x] 🟩 Verified tests fail with current code (4 calls expected, 1 received)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 6: Fix deletion sync for non-note items (Bugs 6 & 7)**
  - [x] 🟩 Removed `if (itemType !== 'note') continue` filter in `deletion-sync.ts` (line 337-341)
  - [x] 🟩 Updated `processRemoteDeletion` in `sd-watcher-callbacks.ts`: task case now does permanent delete (removes SD files via sharded path, cleans up `task_sync_state`, hard-deletes from DB)
  - [x] 🟩 Added imports: `rm` from `fs/promises`, `getShardedPath` from `@notecove/shared`
  - [x] 🟩 Verified Step 5 tests pass (37/37)
  - [x] 🟩 Typecheck passes
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 7: Fix iOS deletion log format (Bug 9)**
  - [x] 🟩 Replaced private `recordDeletion` in `CRDTManager.swift` with `DeletionLogger.shared.recordDeletion` (correct 4-field format)
  - [x] 🟩 Gets vector clock from CRDT state before deletion, falls back to empty `{}` if unavailable
  - [x] 🟩 Detects task vs note item type via `DatabaseManager.getTask(id:)` and uses correct sharded directory
  - [x] 🟩 Existing `DeletionLoggerTests.swift` already validates the correct format (can't run via `pnpm test`)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 8: Fix diagnostics manager paths (Bug 8)**
  - [x] 🟩 Fixed `diagnostics-manager.ts:490,539` to use `getShardedPath('notes', noteId)` instead of flat `path.join(sd.path, 'notes', noteId)`
  - [x] 🟩 Added `getShardedPath` import from `@notecove/shared`
  - [x] 🟩 Typecheck passes
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 9: Clean up legacy `{SD}/media/` references**
  - [x] 🟩 Removed `media` from `SyncDirectoryPaths` interface in `types.ts`
  - [x] 🟩 Removed `media` from `getPaths()` return value in `sd-structure.ts`
  - [x] 🟩 Removed `mkdir(media)` from `sd-structure.ts` `initialize()` — `ImageStorage.saveImage()` creates on-demand
  - [x] 🟩 Deprecated `getMediaPath()` / `getMediaBasePath()` (still needed for `ImageStorage.discoverImageOnDisk()` which is actively called). Changed to compute directly instead of via `getPaths()`
  - [x] 🟩 Removed dead legacy methods from `media-storage.ts`: `readLegacyMedia`, `legacyMediaExists`, `discoverLegacyMediaOnDisk`, `getLegacyMediaPath`, `isValidLegacyMediaId` (all had zero callers in desktop code)
  - [x] 🟩 Removed `isValidLegacyMediaId` export from `storage/index.ts`
  - [x] 🟩 **Plan deviation**: `ImageCleanupManager` path is NOT wrong — it only handles old-format images from the `images` table, which ARE stored in `{SD}/media/`. No fix needed.
  - [x] 🟩 Updated tests: removed legacy method tests from `media-storage.test.ts`, removed `paths.media` expectations from `sd-structure.test.ts`
  - [x] 🟩 All shared tests pass (2285/2285), desktop handler tests pass (62/62), typechecks pass
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 10: Run CI and final review**
  - [x] 🟩 Run full CI (`pnpm format:check && pnpm lint && pnpm typecheck && pnpm test`)
  - [x] 🟩 Code review of all changes (no issues found)
  - [x] 🟩 Fixed additional flat-path bugs in `diagnostics-manager.ts` found during CI: `detectDuplicates` (line 155), `detectMissingCRDTFiles` (line 264), and `detectOrphanedCRDTFiles` (flat directory walk → sharded tree walk). Updated corresponding tests.
  - [x] 🟩 Fixed formatting in 5 files
  - [x] 🟩 All CI green: format ✓, lint ✓, typecheck ✓, tests ✓ (3060 total, 0 failures)
  - [x] 🟩 Update PLAN.md with final status

## Deferred Items

- None

## Plan Critique

### Ordering

Current ordering is correct. Steps 1-2 are the foundational fix, 3-4 build on it, 5-6 are independent but logical next, 7-9 are independent of each other. No earlier step depends on a later one.

### Feedback Loop

After Step 2, we can interactively test by permanently deleting a note and verifying the SD directory is actually removed. This is the earliest useful checkpoint.

### Issues Found in Critique

1. **Missing: `note_sync_state` cleanup** — `permanentlyDeleteNote` doesn't clean up `note_sync_state` rows for notes either (only the remote deletion callback in `sd-watcher-callbacks.ts:589` does). Added to Step 2.

2. **Missing: `deleteTaskSyncState` method doesn't exist** — The sync-state-repository has `deleteNoteSyncState` but no equivalent for tasks. Need to add one. Added to Step 2.

3. **iOS file paths are correct** — Verified that `CRDTManager.swift:1266` `getNoteDirectory` already uses sharding (`{SD}/notes/{firstChar}/{secondChar}/{noteId}`). The iOS bug is only the deletion log format (Bug 9). No additional iOS path fix needed.

4. **`ImageCleanupManager` uses wrong path** — It hardcodes `path.join(sdInfo.path, 'media', image.filename)` which is wrong for new-format images stored in `{SD}/notes/.../attachments/`. Added to Step 9.

5. **`sequence_state` orphans** — Minor data leak (stale rows for deleted items). Not functionally harmful since the item is gone. Not adding explicit cleanup — it's noise without impact.

### Risk Assessment

- **Step 9 (legacy media)** has the widest blast radius — touches types, multiple storage files, and tests. Run typecheck frequently during this step.
- **Step 6 (deletion sync)** changes behavior for all non-note item types. The `processRemoteDeletion` callback in `sd-watcher-callbacks.ts` already has `task`/`folder`/`project` cases, but the task case only soft-deletes. Changing it to permanent-delete is the right fix per the user's direction.
- **Step 7 (iOS)** can't be verified with `pnpm test`. iOS tests require Xcode.

## Design Compliance

Checked fresh against design documents:

- **ADR/storage/format-design.md**:
  - Plan uses `getShardedPath()` utility — matches the "CRITICAL: single characters" sharding rule
  - `{SD}/media/` is NOT in the directory structure spec (it was removed) — removing it from code aligns with spec
  - Deletion log format `{type}|{type_id}|{timestamp}|{vector_clock_json}` — plan follows this for both desktop and iOS
  - No violations found

- **ADR/storage/sync-coordination.md**:
  - Deletion sync should process all item types (`note`, `task`, `folder`, `project`) per the spec — removing the `itemType !== 'note'` filter aligns with this
  - Vector clock conflict resolution for tasks follows same algorithm as notes — no special handling needed
  - No violations found

- **packages/shared/src/utils/sharding.ts**: Canonical utility used throughout, not hand-rolled
- **Database schema**: FK CASCADE handles `tasks`, `task_relationships`, `task_board_positions`. Manual cleanup needed for `note_sync_state` and `task_sync_state` (no FK). Addressed in plan.

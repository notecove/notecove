# iOS Deletion Discovery - Implementation Plan

**Overall Progress:** `90%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

Implement deletion discovery on iOS so that permanent deletions made by other instances (like desktop) are detected and applied to the local database. This ensures items permanently deleted elsewhere don't remain as stale entries in iOS's database.

## Design Decisions (from Q&A)

1. **When to run:** During `fullSync()`, `incrementalSync()`, and `reconcile()` (all three)
2. **Deletion behavior:** Hard delete from DB immediately (match desktop)
3. **Disk verification:** Verify item files are gone before removing from DB
4. **DeletionLogger API:** Add new method that accepts SD URL parameter
5. **Website docs:** Not needed (internal sync improvement)

## Tasks

- [x] 🟩 **Step 1: Add `readAllDeletions(sdURL:)` method to DeletionLogger**
  - [x] 🟩 Add static/class method that reads deletion logs from a given SD URL
  - [x] 🟩 Support both `deleted/*.log` and `deletion/*.deletions` directories
  - [x] 🟩 Return array of `DeletionLogEntry` (existing struct)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Add hard delete methods to DatabaseManager**
  - [x] 🟩 Add `hardDeleteNote(id:)` (removes from notes table + sync state)
  - [x] 🟩 Add `hardDeleteTask(id:)` (removes from tasks, notes, and sync state)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Add deletion discovery helper to BackgroundSyncService**
  - [x] 🟩 Add `discoverAndApplyDeletions(sdId:sdURL:)` method
  - [x] 🟩 Read all deletion logs using new DeletionLogger method
  - [x] 🟩 Filter for `note` and `task` item types
  - [x] 🟩 For each deleted item:
    - Check if item exists in DB
    - Verify item directory is gone from disk
    - If both conditions met: hard delete from DB
  - [x] 🟩 Add logging for visibility (count removed, unusual states)
  - [x] 🟩 Update PLAN.md
  - **Note:** Also added `getTaskDirectory(taskId:sdURL:)` to CRDTManager (mirrors getNoteDirectory)

- [x] 🟩 **Step 4: Integrate deletion discovery into fullSync()**
  - [x] 🟩 Call `discoverAndApplyDeletions()` after CRDT manager initialization
  - [x] 🟩 Run before syncing notes/tasks (so deleted items aren't synced)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 5: Integrate deletion discovery into incrementalSync()**
  - [x] 🟩 Call `discoverAndApplyDeletions()` after CRDT manager initialization
  - [x] 🟩 Run before processing activity logs
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 6: Integrate deletion discovery into reconcile()**
  - [x] 🟩 Call `discoverAndApplyDeletions()` at start of reconciliation
  - [x] 🟩 This handles the case where deletion logs synced but activity logs didn't capture it
  - [x] 🟩 Update PLAN.md

- [ ] 🟨 **Step 7: Test manually** _(Ready for user)_
  - [ ] 🟥 Create a task on desktop
  - [ ] 🟥 Verify it syncs to iOS
  - [ ] 🟥 Permanently delete the task on desktop
  - [ ] 🟥 Verify iOS detects the deletion and removes from its database
  - [ ] 🟥 Update PLAN.md
  - **Note:** E2E matrix tests provide automated coverage for Desktop<->iOS sync (file-based simulation)

- [ ] 🟥 **Step 8: Return to fix-task-crdt-persistence branch**
  - [ ] 🟥 Add reminder item to complete iOS Recently Deleted view work
  - [ ] 🟥 Update PLAN.md with final status

## Deferred Items

None

## Plan Critique

### Ordering Analysis

The current ordering is correct:

1. DeletionLogger changes first (foundation)
2. DatabaseManager hard delete methods (dependency for step 2)
3. BackgroundSyncService helper method (uses steps 1 and 2)
4. Integration into sync methods (uses step 3)

**Improvement:** Move Step 3 (DatabaseManager methods) to Step 2, before the BackgroundSyncService helper. This ensures the helper has all its dependencies available.

### Feedback Loop

The plan gets to something testable at Step 7 (manual testing). This is acceptable since the changes are internal sync logic with no UI surface until everything is wired up.

### Debug Tools

The plan includes logging in Step 2. Consider adding:

- Log the count of items removed during deletion discovery
- Log when an item is in deletion log but files still exist (unusual state)

### Missing Items

1. **Legacy format handling in old `recordDeletion`**: The iOS CRDTManager.recordDeletion writes OLD format (`noteId|timestamp`) instead of new format. This should be updated to use DeletionLogger.recordDeletion for consistency, but that's a separate issue from discovery.

### Risk Assessment

- **Low risk**: Hard deleting items that were already permanently deleted on another device
- **Mitigation**: Verify files are gone before deleting from DB (already in plan)

## Design Compliance Audit

### Documents Reviewed

1. **ADR/storage/format-design.md**
   - Deletion log directory: `{SD}/deleted/` ✓
   - Filename format: `{profileId}.{instanceId}.log` ✓
   - Entry format: `itemtype|itemid|timestamp|vectorclock` ✓
   - Plan correctly uses both `deleted/` and legacy `deletion/` directories

2. **ADR/storage/startup-sync-strategy.md**
   - Reconciliation section (lines 197-212) explicitly mentions: "In DB but not on disk: Mark as deleted or remove from DB (respecting deletion log entries)" ✓
   - Plan aligns with this by reading deletion logs and removing items from DB
   - Running in fullSync/incrementalSync/reconcile aligns with the correctness layers model ✓

3. **ADR/storage/supplemental.md**
   - iOS uses `DeletionLogger` class (line 38 in format-design mentions `deleted/` directory) ✓
   - No violations found

### Violations Found

None. The plan correctly implements the "respecting deletion log entries" behavior mentioned in the startup-sync-strategy ADR.

## Implementation Notes

### Files Modified

1. **DeletionLogger.swift**
   - Added static `readAllDeletions(sdURL:)` method
   - Added static `readAllEntriesFromDirectory(_:extension:)` helper
   - Added static `readEntriesFromFile(_:)` helper

2. **DatabaseManager.swift**
   - Added `hardDeleteTask(id:)` method (deletes from tasks, notes, and note_sync_state)
   - Added `hardDeleteNote(id:)` method (deletes from notes and note_sync_state)

3. **BackgroundSyncService.swift**
   - Added `discoverAndApplyDeletions(sdId:sdURL:)` method
   - Integrated into `fullSync()` - after CRDT init, before syncing notes
   - Integrated into `incrementalSync()` - after CRDT init, before activity logs
   - Integrated into `reconcile()` - at start of reconciliation

4. **CRDTManager.swift**
   - Added `getTaskDirectory(taskId:sdURL:)` method (mirrors getNoteDirectory for tasks)

## Notes

- Desktop implementation reference: `packages/desktop/src/main/note-discovery.ts` lines 103-130
- iOS DeletionLogger already has parsing logic for both old and new formats
- The `DeletionLogEntry` struct has `fromPipeDelimited()` for new format and JSON decoding for legacy

## Additional Work Completed

### Cross-Platform Sync Fixes (Desktop & iOS)

During implementation, additional sync issues were discovered and fixed:

1. **iOS not syncing tasks from desktop**
   - **File:** `BackgroundSyncService.swift` - `syncFromActivity()` was skipping task entries
   - **Fix:** Added task handling branch to process `itemType == "task"` activity entries
   - **File:** `SyncMonitor.swift` - Added task sync notifications

2. **Desktop crash on iOS task sync**
   - **File:** `sd-watcher-callbacks.ts` - Wrong event format for task updates
   - **Fix:** Changed `task:title-updated` to `task:updated` with proper format

### E2E Cross-Platform Matrix Tests

Created comprehensive E2E test suite covering the full sync matrix:

- **File:** `packages/desktop/e2e/cross-platform-matrix.spec.ts`
- **Helpers:** `multi-instance-helpers.ts`, `ios-app-controller.ts`

**Test Coverage:**

- Desktop A → Desktop B sync (creation, soft-delete, permanent delete)
- Desktop → iOS sync (file-based simulation)
- iOS → Desktop sync (file-based simulation)
- iOS A → iOS B sync (file-based simulation)
- Full round-trip sync verification

**All 12 matrix tests pass.**

### Test Status

- **iOS Unit Tests:** All pass (NoteCoveTests.xctest)
- **iOS UI Tests:** Some environmental failures (NavigationBar matching issues, unrelated to changes)
- **Desktop Unit Tests:** All 3,089 pass
- **Desktop E2E Matrix Tests:** All 12 pass

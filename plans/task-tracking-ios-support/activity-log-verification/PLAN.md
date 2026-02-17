# Activity Log Verification on Restart

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

## Context

On iOS, activity log watermarks are persisted to SQLite. When the app is killed while items are in the polling group (waiting for iCloud file delivery), those polling group entries are lost. On restart, watermarks skip already-processed activity entries, so those items are never re-added to the polling group. Stale data persists indefinitely.

Desktop is NOT affected: watermarks are in-memory only (`lastSeenLineCount = new Map()`), so all activity entries are re-read from scratch on restart. Desktop also runs a 30-minute full repoll that adds all active items to the polling group.

**The fix**: On startup, scan activity logs backwards and compare expected sequences against local vector clocks. Items with unmet sequences get added to the polling group.

## Prerequisites

Vector clocks must be persisted for all item types on iOS. Current gaps:

| Item Type | iOS table                            | Bridge tracking                                                   | Gap                                                                                          |
| --------- | ------------------------------------ | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Notes     | `note_sync_state`                    | `applyLogFileWithTracking()` + `noteVectorClocks` map             | None — works correctly                                                                       |
| Tasks     | `note_sync_state` (taskId as noteId) | Same as notes                                                     | None — works correctly                                                                       |
| Folders   | `folder_sync_state`                  | `applyFolderTreeLogFile()` — **no tracking, no vector clock map** | Table exists but never written to; **bridge has no tracking infrastructure**                 |
| Projects  | `projects_sync_state`                | `applyProjectsLogFile()` — **no tracking, no vector clock map**   | Missing `vector_clock` + `document_state` columns; **bridge has no tracking infrastructure** |

**Key finding from critique:** The gap for folders/projects is deeper than just "DB not populated." The JS bridge functions (`applyFolderTreeLogFile`, `applyProjectsLogFile`) don't track vector clocks at all — unlike `applyLogFileWithTracking` which populates `noteVectorClocks`. We need to add tracking to these bridge functions (new state maps, filename parsing for instanceId, sequence counting) before we can persist vector clocks to the DB.

Per `ADR/storage/activity-log-consumption.md`: "Use `applyLogFileWithTracking` — not `applyLogFile`." Extending this principle to folders/projects.

## User Decisions

- Q1: Match desktop schema exactly for `projects_sync_state` (Option C)
- Q2: Fix `processActivityFile` to pass through all item types (folder, project, etc.)
- Q3: Put verification logic in shared `activity-sync.ts`
- Q4: Desktop is safe (confirmed by investigation), but shared code benefits both platforms

## Algorithm: Backward-Scan Verification

For each other instance's activity log file:

1. Read all lines from the file
2. Start from the **end**, take the newest 100 entries
3. Parse each entry (`itemType|itemId|sequence`), deduplicate by `(itemType, itemId)` keeping highest sequence
4. For each unique item, look up local vector clock and check: `vectorClock[sourceInstanceId] >= expectedSequence`
5. If **all** entries in the batch are satisfied → done for this file
6. If **any** are unsatisfied → collect unsatisfied items, read the next-newest 100 entries, repeat
7. Stop when finding a fully-satisfied batch (or reaching the beginning of the file)
8. Filter out items in the deletion log
9. Return items needing polling group entries with their expected sequences

Pre-load all vector clocks for the SD at the start (bulk fetch) to avoid per-item DB queries.

**Edge case — first startup after migration:** The DB will have no vector clocks for folders or projects (never persisted before). The backward scan treats "no vector clock found" as "needs sync" — these items are added to the polling group. This is correct: folders/projects are cheap singletons, and polling them is the safe default.

---

## Tasks

### Step 1: iOS DB Migration — `projects_sync_state` schema

🟩 Done

- [x] 🟩 Write XCTest: `testProjectsSyncStateHasVectorClockSchema`, `testProjectsSyncStateUpsertUpdatesExisting`
- [x] 🟩 Bump iOS DB version (v8 → v9, migration `v9_projects_sync_state_vector_clock`)
- [x] 🟩 Migration: drop and recreate `projects_sync_state` with desktop-matching columns
- [x] 🟩 Update `ProjectsSyncStateRecord` in `Schema.swift` (vectorClock, documentState, updatedAt)
- [x] 🟩 Update `DatabaseManager`: `fetchProjectsSyncState(sdId:)`, `upsertProjectsSyncState(_:)`
- [x] 🟩 Update `ProjectsSyncManager.syncProjects()` to remove old sequence-based API calls
- [x] 🟩 Fix `TaskTrackingIntegrationTests.testProjectsSyncState()` to use new API
- [x] 🟩 All tests pass (27/27)
- [x] 🟩 Also added: `fetchFolderSyncState`, `upsertFolderSyncState`, `fetchAllNoteSyncStates` (ahead of Steps 2, 4)
- [x] 🟩 Update PLAN.md

### Step 2: Add vector clock tracking to folder bridge + persist on iOS

🟩 Done

This step has two layers: (a) add tracking to the JS bridge so vector clocks are computed when folder CRDT logs are applied, and (b) persist the tracked vector clocks to the iOS DB.

**Bridge layer (TypeScript):**

- [x] 🟩 Write Jest unit test: 4 tests in `vector-clock-tracking.test.ts` (Folder Vector Clock Tracking suite)
- [x] 🟩 Add `folderVectorClocks` map to `state.ts` (similar to `noteVectorClocks`)
- [x] 🟩 Modify `applyFolderTreeLogFile()` in `folder-operations.ts` to accept optional `filename` param, parse for instanceId, track sequence numbers (follows `applyLogFileWithTracking` pattern)
- [x] 🟩 Add `getFolderVectorClock(sdId)` bridge function in `folder-operations.ts` + registered in `index.ts`
- [x] 🟩 All 4 Jest tests pass

**iOS layer (Swift):**

- [x] 🟩 Add `DatabaseManager.upsertFolderSyncState()` and `fetchFolderSyncState(sdId:)` methods (done in Step 1)
- [x] 🟩 Write XCTest for `upsertFolderSyncState`/`fetchFolderSyncState` (`testFolderSyncStateUpsertAndFetch` — passed)
- [x] 🟩 Add Swift wrapper `CRDTManager.getFolderVectorClock(sdId:)` + `getFolderTreeStateBase64(sdId:)` in `CRDTManager+Folders.swift`
- [x] 🟩 Update `CRDTManager+Folders.swift:loadFolderTreeState` to pass filename to `applyFolderTreeLogFile` (enables tracking)
- [x] 🟩 Update `BackgroundSyncService.syncFolders()` to persist vector clock + document state via `upsertFolderSyncState`
- [x] 🟩 iOS build + all tests pass (DatabaseTests + TaskTrackingIntegrationTests)
- [x] 🟩 Update PLAN.md

### Step 3: Add vector clock tracking to projects bridge + persist on iOS

🟩 Done

Same two-layer approach as Step 2 but for the projects document.

**Bridge layer (TypeScript):**

- [x] 🟩 Write Jest unit test: 4 tests in `vector-clock-tracking.test.ts` (Projects Vector Clock Tracking suite)
- [x] 🟩 Add `projectsVectorClocks` map to `state.ts`
- [x] 🟩 Modify `applyProjectsLogFile()` in `project-operations.ts` to accept optional `filename` param, parse for instanceId, track sequence numbers
- [x] 🟩 Add `getProjectsVectorClock(sdId)` bridge function in `project-operations.ts` + registered in `index.ts`
- [x] 🟩 All 4 Jest tests pass

**iOS layer (Swift):**

- [x] 🟩 Add Swift wrapper `CRDTManager.getProjectsVectorClock(sdId:)` + `getProjectsStateBase64(sdId:)` in `CRDTManager+Projects.swift`
- [x] 🟩 Update `CRDTManager+Projects.swift:loadProjectsDocFromDisk` to pass filename to `applyProjectsLogFile` (enables tracking)
- [x] 🟩 Update `ProjectsSyncManager.syncProjects()` to persist vector clock + document state via `upsertProjectsSyncState`
- [x] 🟩 iOS build + all tests pass (DatabaseTests + TaskTrackingIntegrationTests)
- [x] 🟩 Update PLAN.md

### Step 4: Add bulk vector clock fetch to iOS `DatabaseManager`

🟩 Done (completed during Step 1)

- [x] 🟩 Write XCTest: `testFetchAllNoteSyncStates` — insert 5 records for one SD + 1 for another, verify bulk fetch returns correct 5
- [x] 🟩 Add `fetchAllNoteSyncStates(sdId:) → [NoteSyncStateRecord]` to `DatabaseManager`
- [x] 🟩 `fetchFolderSyncState(sdId:)` and `fetchProjectsSyncState(sdId:)` also added in Step 1
- [x] 🟩 All tests pass
- [x] 🟩 Update PLAN.md

### Step 5: Fix `processActivityFile` to handle all item types

🟩 Done

Previously `processActivityFile` (line 127 of `activity-operations.ts`) skipped folder/project/media entries.

- [x] 🟩 Write Jest unit test: 10 tests in `activity-operations.test.ts` covering all item types, watermark processing, backward compat
- [x] 🟩 Add `itemType` and `itemId` fields to return type (keep `noteId` as backward compat alias)
- [x] 🟩 Remove the skip filter: `if (itemType && itemType !== 'note' && itemType !== 'task') { continue; }`
- [x] 🟩 Legacy entries default to `itemType: 'note'`
- [x] 🟩 `BackgroundSyncService.syncFromActivity()` already handles project/folder routing (lines 830-844) — was written anticipating this fix
- [x] 🟩 Swift `ActivitySync.syncFromOtherInstances()` already expects `itemType`/`itemId` fields (lines 84-88) — was written anticipating this fix
- [x] 🟩 All 69 ios-bridge Jest tests pass (5 suites), TypeScript compiles, iOS builds
- [x] 🟩 Update PLAN.md

### Step 6: Implement shared backward-scan verification

🟩 Done

Core algorithm implemented in `packages/shared/src/storage/activity-sync.ts` as a pure async function.

- [x] 🟩 Write Jest unit tests: 19 tests in `startup-verification.test.ts` covering:
  - Empty activity directory, all satisfied, unmet sequences, missing vector clocks
  - Own instance skipping, deleted items filtering, all item types
  - Multiple instance files with merged expectedSequences, deduplication (highest seq)
  - Backward expansion with batches, stop at satisfied batch
  - Rollover files, empty files, whitespace files, non-.log files
  - Folder/project singleton vector clock key lookup
  - Sequence equality (>=) checks
- [x] 🟩 Exported `parseActivityLine()` (was private, needed by verification)
- [x] 🟩 Exported `ParsedActivityLine` interface
- [x] 🟩 Defined `StartupVerificationProvider` interface with 4 async methods
- [x] 🟩 Defined `StaleItem` type: `{ itemType, itemId, expectedSequences: Map<string, number> }`
- [x] 🟩 Implemented `verifyActivityLogsOnStartup()`:
  - Uses `parseActivityFilename` and `parseActivityLine` for parsing
  - `getVectorClockKey()` maps folder→"folders", project→"projects", others→itemId
  - Backward batch scanning with configurable `batchSize` (default 100)
  - Cross-file deduplication with per-instance highest sequence tracking
  - Deletion filtering via provider
- [x] 🟩 All 19 new tests pass, all 48 existing activity-sync tests pass, TypeScript compiles
- [x] 🟩 Update PLAN.md

### Step 7: Wire up verification on iOS startup

🟩 Done

**Plan deviation:** Implemented the verification directly in Swift rather than via the JS bridge. The shared TypeScript algorithm uses async/Promise patterns that don't work well with JavaScriptCore's synchronous evaluation. The Swift implementation follows the same backward-scan algorithm and uses the same parsing logic.

- [x] 🟩 Implemented `verifyActivityLogsOnStartup(sdId:sdURL:) -> Int` in `BackgroundSyncService.swift`:
  - Pre-loads vector clocks from DB (notes via `fetchAllNoteSyncStates`, folders via `fetchFolderSyncState`, projects via `fetchProjectsSyncState`)
  - Loads deletion log via `DeletionLogger.readAllDeletions(sdURL:)`
  - Lists and parses activity files, scans backwards in batches of 100
  - Maps folder→"folders", project→"projects" for vector clock key lookup
  - Adds stale items to polling group with `reason: "startup-verification"` and expected sequences
- [x] 🟩 Added `parseActivityFilenameSwift(_:)` helper — Swift port supporting all 4 filename formats
- [x] 🟩 Called verification in `incrementalSync()` after activity log processing, before timers
- [x] 🟩 Fixed bug: `closeFolderTree` and `closeProjectsDoc` weren't clearing vector clock maps, causing reload failures
  - Added `folderVectorClocks.delete(sdId)` to `closeFolderTree()` in `folder-operations.ts`
  - Added `projectsVectorClocks.delete(sdId)` to `closeProjectsDoc()` in `project-operations.ts`
  - Fixed `FolderOperationsTests.testFolderOperations_PersistAcrossReload` (was the only unexpected failure)
- [x] 🟩 iOS build passes, all iOS tests pass (289 tests, 0 unexpected failures, 32 pre-existing expected failures)
- [x] 🟩 Update PLAN.md

### Step 8: Wire up verification on desktop (optimization)

🟩 Done

Desktop is already safe (watermarks in-memory, re-reads all activity on restart, 30-min full repoll). This step adds the backward-scan as an optimization: stale items are immediately added to the polling group with their expected sequences rather than waiting for the sync chain to time out (~60s) and hand off. Net effect: faster catch-up after restart when iCloud is slow.

- [x] 🟩 Added `'startup-verification'` to `PollingGroupReason` type in `polling-group.ts`
- [x] 🟩 Added `'startup-verification'` case to `priorityForReason()` (normal priority) and `checkExitCriteria()` (same as fast-path-handoff)
- [x] 🟩 Exported `verifyActivityLogsOnStartup`, `StartupVerificationProvider`, `StaleItem` from shared package index
- [x] 🟩 Implemented `runStartupVerification()` private method in `SDWatcherManager`:
  - `listActivityFiles()`: via `NodeFileSystemAdapter.listFiles()`
  - `readActivityFile()`: via `NodeFileSystemAdapter.readFile()` + TextDecoder
  - `getAllVectorClocks()`: queries `getNoteSyncStatesBySd()`, `getFolderSyncState()`, `getProjectsSyncStateRepository().getProjectsSyncState()`
  - `getDeletedItemIds()`: reads deletion log files from disk (supports all 3 formats)
- [x] 🟩 Added `addToPollingGroupWithType()` private method for startup verification items
- [x] 🟩 Called verification in `runInitialSync()` after `waitForPendingSyncs()`, before grace period end
- [x] 🟩 Notes/tasks added to polling group; folders/projects logged (singletons, sync on next poll)
- [x] 🟩 Written 10 Jest tests in `startup-verification-desktop.test.ts` covering:
  - Empty activity dir, own instance skip, stale notes, satisfied sequences
  - Task items, folder/project singleton keys, deletion log filtering
  - Old-format deletions, missing deletion dir
- [x] 🟩 All tests pass, TypeScript compiles (shared + desktop), iOS bridge rebuilt
- [x] 🟩 Update PLAN.md

### Step 9: Update ADR

🟩 Done

- [x] 🟩 Updated `ADR/storage/startup-sync-strategy.md`:
  - Added Layer 1.5 ("Activity Log Verification") to the correctness model diagram (now 4 layers)
  - Added full "Activity Log Verification (Layer 1.5)" section documenting:
    - The iOS-specific vulnerability (persisted watermarks skip already-processed entries)
    - Desktop safety (in-memory watermarks) and optimization benefit
    - Backward-scan algorithm
    - Vector clock persistence table (all 4 item types, both platforms)
    - When verification runs (iOS: incrementalSync, Desktop: runInitialSync)
    - How stale items are handled (notes/tasks → polling group, folders/projects → singletons)
  - Updated warm start behavior to include step 5 (Layer 1.5 verification)
  - Updated Polling Groups → Relationship to Startup to reference Layer 1.5
  - Updated Reconciliation step 4 to reference Layer 1.5
  - Updated Implementation Files tables (iOS, Desktop, Shared)
  - Updated Design Compliance to reference `activity-log-consumption.md`
- [x] 🟩 Update PLAN.md with final status

## Design Compliance

### Documents Checked

| Document                                  | Status                                                                                                                                                                                |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ADR/storage/startup-sync-strategy.md`    | Plan extends the 3-layer model with a new Layer 1.5. No violations — additive change. Line 212 will be updated to reference the new layer.                                            |
| `ADR/storage/activity-log-consumption.md` | Plan enforces the key invariant (entry not "done" until sequence verified). Steps 2-3 extend `applyLogFileWithTracking` pattern to folders/projects per the ADR's mandate. Compliant. |
| `ADR/storage/sync-coordination.md`        | Activity log format unchanged. Parsing uses existing `parseActivityFilename`/`parseActivityLine`. Compliant.                                                                          |
| `ADR/storage/format-design.md`            | No CRDT format changes. Vector clock reads use existing binary parsing. Compliant.                                                                                                    |
| `ADR/testing/ios-testing.md`              | XCTests follow existing patterns (CRDTManagerTests, DatabaseManager tests). Compliant.                                                                                                |
| `ADR/testing/unit-tests.md`               | Jest tests follow existing patterns (activity-sync.test.ts). Compliant.                                                                                                               |

### Potential Concerns

- **DB migration (Step 1)**: Dropping `last_synced_sequence` from `projects_sync_state` means `ProjectsSyncManager.syncProjects()` can no longer use sequence-based sync checking. The vector clock replaces it as a more accurate mechanism. `syncProjects()` must be updated to not reference `lastSyncedSequence`.
- **processActivityFile return type change (Step 5)**: Adding `itemType` to the return type is a breaking change for Swift callers. `BackgroundSyncService.syncFromActivity()` must be updated to handle the new field and route by item type.
- **Bridge function naming**: Folder/project vector clock functions follow new naming (`getFolderVectorClock`, `getProjectsVectorClock`). This is consistent with existing bridge naming patterns.
- **First startup after migration**: No vector clocks exist for folders/projects. Backward scan treats these as "needs sync" and adds to polling group. This is correct and cheap (singletons).

## Deferred Items

None

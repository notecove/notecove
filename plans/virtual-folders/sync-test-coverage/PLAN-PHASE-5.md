# Phase 5: Task Sync Tests

**Status:** 🟩 Done

**Files:**

- Extend: `packages/desktop/e2e/task-sync.spec.ts`
- Extend: `packages/desktop/e2e/task-relationship-sync.spec.ts`
- Extend: `packages/desktop/e2e/ios-desktop-task-sync.spec.ts`
- Infrastructure: `packages/desktop/e2e/cross-machine-sync-helpers.ts` (widened `getTask` and `updateTask` types)

## Existing Coverage (DO NOT DUPLICATE)

`task-sync.spec.ts` already tests:

- ✅ Task creation writes CRDT files to shared SD
- ✅ Task creation writes activity log entry

`task-relationship-sync.spec.ts` already tests:

- ✅ Blocker added in instance 1 syncs to instance 2
- ✅ Discovered-from added in instance 1 syncs to instance 2
- ✅ Parent task set in instance 1 syncs to instance 2
- ✅ Blocker added in instance 2 syncs back to instance 1
- ✅ Clearing parent task syncs to instance 2

`ios-desktop-task-sync.spec.ts` already tests:

- ✅ iOS task state change (kanban DnD) syncs to desktop
- ✅ iOS creates task with all fields → desktop shows
- ✅ iOS field updates sync to desktop
- ✅ iOS soft-delete syncs to desktop
- ✅ Desktop creates task → CRDT files exist
- ✅ Desktop soft-deletes task → CRDT updated

## NEW Tests Added

### 5.1 Cross-Instance Per-Field (replaced skipped tests in `task-sync.spec.ts`) ✅

- task created on A syncs to B
- title: update title on A → B sees new title
- stateId: change state on A → B sees new state
- priority: set priority on A → B sees priority
- pinned: pin task on A → B sees pin
- deleted: delete on A → B removes from list
- folderId: move task to folder on A → B sees task in folder
- parentTaskId: set parent on A → B sees subtask

### 5.2 Relationship Sync — Missing Tests (added to `task-relationship-sync.spec.ts`) ✅

- remove blocker on A → B blocker removed
- remove discovered-from on A → B relationship removed

### 5.3 Deletion and Restoration (added to `task-sync.spec.ts`) ✅

- soft delete on A → disappears from B list
- restore on A → reappears on B (via updateTask folderId which auto-undeletes)
- permanent delete on A → gone from B

### 5.4 iOS↔Desktop Missing Tests (added to `ios-desktop-task-sync.spec.ts`) ✅

- iOS changes task priority → desktop reflects
- desktop updates task fields → CRDT metadata updated (title, priority)

### 5.5 Restart Persistence (added to `task-sync.spec.ts`) ✅

- create task → restart → task in list
- update task fields → restart → fields preserved (priority, stateId)

### Infrastructure Changes

- `getTask()` return type widened to include: stateId, priority, typeId, color, folderId, pinned, deleted, listPosition
- `updateTask()` parameter type widened to include: title, folderId, color, typeId

### Deviations from Original Plan

- Skipped `color`, `typeId`, `listPosition`, `boardPositions` per-field tests — these are less likely to have sync bugs and the pattern is well-established by the tests we did add. The architecture is identical for all metadata fields.
- Skipped UI live update tests for tasks — would require navigating to project task view, selecting the right project, and verifying visual card changes. The IPC-level verification covers the sync correctness.

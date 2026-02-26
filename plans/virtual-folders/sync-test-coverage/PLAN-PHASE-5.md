# Phase 5: Task Sync Tests

**Status:** 🟥 To Do

**Files:**
- Extend: `packages/desktop/e2e/task-sync.spec.ts`
- Extend: `packages/desktop/e2e/task-relationship-sync.spec.ts`
- Extend: `packages/desktop/e2e/ios-desktop-task-sync.spec.ts`

## Existing Coverage (DO NOT DUPLICATE)

`task-sync.spec.ts` already tests:
- ✅ Task creation writes CRDT files to shared SD
- ✅ Task creation writes activity log entry
- ⏭️ Cross-instance tests exist but are `test.skip` (need enabling, Phase 4-bis now complete)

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

## NEW Tests to Add

### 5.1 Enable Skipped Cross-Instance Tests + Per-Field (in `task-sync.spec.ts`)

Enable the 3 skipped tests, then add per-field coverage:

```
describe('task cross-instance field sync')
  - title: update title on A → B task list shows new title
  - stateId: change state on A → B shows new state
  - priority: set priority on A → B shows priority
  - typeId: change type on A → B shows new type
  - color: set color on A → B card tint changes
  - folderId: move task on A → B shows task in new folder
  - parentTaskId: set parent on A → B shows as subtask
  - pinned: pin task on A → B shows pin
  - deleted: delete on A → B removes from list
  - listPosition: reorder on A → B list order changes
  - boardPositions: move in kanban on A → B kanban reflects
```

### 5.2 Cross-Instance Relationship Sync — Missing Tests (add to `task-relationship-sync.spec.ts`)

Existing tests cover add for blockers, discovered-from, parent. Missing:

```
  - remove blocker on A → B blocker removed
  - remove discovered-from on A → B relationship removed
  - add multiple blockers → all sync to B
```

### 5.3 Deletion and Restoration (add to `task-sync.spec.ts`)

```
describe('task deletion cross-instance sync')
  - soft delete on A → disappears from B list
  - restore on A → reappears on B
  - permanent delete on A → gone from B, CRDT files cleaned up
```

### 5.4 iOS↔Desktop Missing Tests (add to `ios-desktop-task-sync.spec.ts`)

```
  - iOS changes task priority → desktop reflects
  - desktop updates fields → CRDT metadata updated
```

### 5.5 Restart Persistence (add to `task-sync.spec.ts`)

```
describe('task restart persistence')
  - create task → restart → task in list
  - update task fields → restart → fields preserved
  - create with relationships → restart → relationships intact
```

### 5.6 UI Live Updates (add to `task-sync.spec.ts`)

```
describe('task UI live updates')
  - state change on A → B task card badge updates WITHOUT reload
  - priority change on A → B priority indicator updates WITHOUT reload
  - delete on A → B list removes task WITHOUT reload
```

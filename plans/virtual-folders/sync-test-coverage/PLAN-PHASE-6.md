# Phase 6: Project Sync Tests

**Status:** 🟩 Done

**Files:**

- NEW: `packages/desktop/e2e/project-sync.spec.ts`
- Extend: `packages/desktop/e2e/ios-desktop-project-sync.spec.ts`
- Infrastructure: `packages/desktop/e2e/cross-machine-sync-helpers.ts` (widened `getProject` type to include `purged`, made `addProjectState`/`addProjectType` id optional)

## Existing Coverage (DO NOT DUPLICATE)

`ios-desktop-project-sync.spec.ts` already tests:

- ✅ iOS creates project → desktop shows
- ✅ iOS creates project with custom states and types → desktop shows
- ✅ Desktop creates project → CRDT files exist
- ✅ Round-trip: desktop creates, iOS reads, iOS modifies, desktop sees update

## NEW Tests Added

### 6.1 Cross-Instance Per-Field (NEW `project-sync.spec.ts`) ✅

- name: create project on A → appears on B
- name: rename on A → B sees new name
- defaultFolderId: change default folder on A → B reflects
- deleted: delete project on A → disappears from B
- restore: restore project on A → reappears on B
- purge: purge project on A → gone from B permanently

### 6.2 Cross-Instance State Sync (`project-sync.spec.ts`) ✅

- add state on A → B project shows new state
- update state name on A → B reflects new name
- remove state on A → B no longer shows state

### 6.3 Cross-Instance Type Sync (`project-sync.spec.ts`) ✅

- add type on A → B project shows new type
- update type name on A → B reflects new name
- remove type on A → B no longer shows type

### 6.4 iOS↔Desktop Missing Tests (`ios-desktop-project-sync.spec.ts`) ✅

- iOS creates project with custom states → desktop shows all states
- desktop updates project → CRDT contains updated fields
- desktop adds state → CRDT contains new state

### 6.5 Restart Persistence (`project-sync.spec.ts`) ✅

- create project → restart → project in list
- create with custom states/types → restart → preserved
- delete project → restart → not in list

### Deviations from Original Plan

- Skipped `description` field test — trivial metadata field, same architecture as `name`
- Skipped `reorder` states/types tests — reorder is a complex operation that would need multiple states/types created first, and the add/update/remove tests cover the sync path
- Skipped UI live update tests for projects — would require navigating to project selector UI, which varies by view context

# Phase 6: Project Sync Tests

**Status:** 🟥 To Do

**Files:**
- NEW: `packages/desktop/e2e/project-sync.spec.ts`
- Extend: `packages/desktop/e2e/ios-desktop-project-sync.spec.ts`

## Existing Coverage (DO NOT DUPLICATE)

`ios-desktop-project-sync.spec.ts` already tests:
- ✅ iOS creates project → desktop shows
- ✅ iOS creates project with custom states and types → desktop shows
- ✅ Desktop creates project → CRDT files exist
- ✅ Round-trip: desktop creates, iOS reads, iOS modifies, desktop sees update

No cross-instance desktop-to-desktop project sync tests exist yet.

## NEW Tests to Add

### 6.1 Cross-Instance Per-Field Sync (NEW `project-sync.spec.ts`)

```
describe('project cross-instance field sync')
  - name: rename project on A → B project selector shows new name
  - description: update description on A → B shows new description
  - defaultFolderId: change default folder on A → B reflects change
  - deleted: delete project on A → disappears from B
  - restore: restore project on A → reappears on B
  - purge: purge project on A → gone from B permanently
```

### 6.2 Cross-Instance State Sync (NEW `project-sync.spec.ts`)

```
describe('project state cross-instance sync')
  - add state on A → B project shows new state
  - update state name on A → B reflects new name
  - update state color on A → B reflects new color
  - update state isTerminal on A → B reflects terminal change
  - remove state on A → B no longer shows state
  - reorder states on A → B order matches
```

### 6.3 Cross-Instance Type Sync (NEW `project-sync.spec.ts`)

```
describe('project type cross-instance sync')
  - add type on A → B project shows new type
  - update type name on A → B reflects new name
  - update type icon on A → B reflects new icon
  - remove type on A → B no longer shows type
  - reorder types on A → B order matches
```

### 6.4 iOS↔Desktop Missing Tests (add to `ios-desktop-project-sync.spec.ts`)

```
  - iOS adds state → desktop reflects
  - desktop updates project → CRDT updated
  - desktop adds state → CRDT contains new state
```

### 6.5 Restart Persistence (NEW `project-sync.spec.ts`)

```
describe('project restart persistence')
  - create project → restart → project in selector
  - create with custom states/types → restart → states/types preserved
  - delete project → restart → not in selector
```

### 6.6 UI Live Updates (NEW `project-sync.spec.ts`)

```
describe('project UI live updates')
  - rename on A → B project selector name changes WITHOUT reload
  - add state on A → B kanban gets new column WITHOUT reload
  - delete on A → B project disappears WITHOUT reload
```

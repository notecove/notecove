# Phase 2: NOTE-7xk — Move Task Between Projects + Autocomplete on Slug

**Progress:** `0%`

## Context

Two features:

1. Autocomplete should also match on task slug text (e.g., typing `NOTE-p67` finds the task)
2. Add ability to move a task to a different project (desktop + iOS)
   - State/type mapping: match by name, prompt user if no match
   - Subtasks stay in original project

## Tasks

### Step 2.1: Slug-based autocomplete matching (TDD)

**RED phase:**

- [ ] 🟥 Write tests for `task.search()` (or equivalent) that verify searching by slug text returns matches
  - e.g., searching "NOTE-p67" returns the task with that slug
  - Search should match both title AND slug

**GREEN phase:**

- [ ] 🟥 Update task search handler in `packages/desktop/src/main/ipc/handlers/task-handlers.ts` (or task-repository) to include slug matching
- [ ] 🟥 Grep for and update all test mocks for task search

### Step 2.2: Move task — shared logic (TDD)

**RED phase:**

- [ ] 🟥 Write unit tests for move-task logic:
  - Happy path: move task, projectId updated
  - State mapping by name: "Doing" → "Doing" in target project
  - State not found: returns list of target states for user to pick
  - Type mapping by name: same logic
  - Type not found: returns list of target types
  - Subtasks: NOT moved (stay in original project)
  - Parent task reference: cleared if parent is in original project

**GREEN phase:**

- [ ] 🟥 Implement shared move-task logic (could be in shared package or desktop service)
  - `moveTaskToProject(taskId, targetProjectId)`: returns `{ success }` or `{ needsStateMapping: TargetState[] }` or `{ needsTypeMapping: TargetType[] }`
- [ ] 🟥 Grep for and update all test mocks for task move

### Step 2.3: Move task — desktop IPC handler

- [ ] 🟥 Add/update IPC handler `task:moveToProject` in task-handlers.ts
  - Accepts: `{ taskId, targetProjectId, newStateId?, newTypeId? }`
  - Updates task CRDT metadata (projectId, stateId, typeId)
  - Clears parentTaskId if parent is in different project
  - Broadcasts events
- [ ] 🟥 Update electron.d.ts type definitions
- [ ] 🟥 Update preload.ts to expose the new handler
- [ ] 🟥 Write unit tests for the handler

### Step 2.4: Move task — desktop UI

- [ ] 🟥 Add "Move to Project" option to task context menu / task detail panel
- [ ] 🟥 Create project picker component (or reuse existing)
- [ ] 🟥 Create state/type mapping dialog:
  - Shows when target project has no matching state/type by name
  - Dropdown to select target state/type
  - Confirm/cancel
- [ ] 🟥 Wire up to IPC handler
- [ ] 🟥 Write component tests

### Step 2.5: Move task — iOS bridge + UI

- [ ] 🟥 Add `task.moveToProject` bridge operation in shared ios-bridge
- [ ] 🟥 Implement Swift-side handler in CRDTManager+Tasks or similar
- [ ] 🟥 Add "Move to Project" UI in iOS task detail view
- [ ] 🟥 State/type mapping dialog on iOS
- [ ] 🟥 Write iOS tests (XCTest)

### Step 2.6: E2E tests for move task

- [ ] 🟥 Playwright E2E: move task to different project (happy path)
- [ ] 🟥 Playwright E2E: move task with state mapping prompt
- [ ] 🟥 Playwright E2E: verify subtasks stay in original project

### Step 2.7: Update plan docs

- [ ] 🟥 Update PLAN.md and PLAN-PHASE-2.md with progress and deviations

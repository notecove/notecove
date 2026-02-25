# Phase 2: NOTE-7xk — Move Task Between Projects + Autocomplete on Slug

**Progress:** `100%` ✅

## Context

Two features:

1. Autocomplete should also match on task slug text (e.g., typing `NOTE-p67` finds the task)
2. Add ability to move a task to a different project (desktop + iOS)
   - State/type mapping: match by name, prompt user if no match
   - Subtasks stay in original project

## Tasks

### Step 2.1: Slug-based autocomplete matching

- [x] 🟩 **Already implemented** — `searchTasks()` in task-repository detects slug patterns and searches by ID prefix. TaskLink autocomplete uses `task.search()`. No changes needed.

### Step 2.2: Move task — repository logic (TDD)

- [x] 🟩 Wrote 11 RED tests for `moveTaskToProject` covering: state mapping by name, fallback to first non-terminal, type mapping, type clearing, parentTaskId clearing, overrides, folder update, error cases, subtask handling
- [x] 🟩 Implemented `moveTaskToProject()` in task-repository.ts (~80 lines)
- [x] 🟩 All 68 task-repository tests pass (GREEN)

**Deviations from plan:**

- Implemented in task-repository.ts (desktop-only) rather than shared package — move logic is tightly coupled to SQL queries
- API is simpler: `moveTaskToProject(taskId, targetProjectId, overrides?)` with overrides for state/type. Client-side handles user prompts for mapping.

### Step 2.3: Move task — desktop IPC handler

- [x] 🟩 Added `handleMoveTaskToProject` in task-handlers.ts with CRDT + SQL dual update
- [x] 🟩 Added `moveToProject` to preload API (task-api.ts)
- [x] 🟩 Added type definition to electron.d.ts, browser-stub.ts, web-client.ts
- [x] 🟩 Added `moveTaskToProject` mock to test-utils.ts
- [x] 🟩 Typecheck passes

### Step 2.4: Move task — desktop UI

- [x] 🟩 Created `MoveToProjectDialog` component with project picker, state/type mapping overrides, subtask warning
- [x] 🟩 Added "Move to project..." to task context menu (single-task only)
- [x] 🟩 Added "Move to project" icon button to `TaskDetailHeader`
- [x] 🟩 Wired up through `useTaskContextMenu` hook and `TaskDetailPanel`
- [x] 🟩 All existing tests pass

### Step 2.5: Move task — iOS bridge + UI

- [x] 🟩 Added `moveTaskToProject` bridge operation in shared ios-bridge (task-operations.ts)
  - Atomic CRDT transaction: updates projectId, stateId, typeId, parentTaskId=null, folderId, boardPositions=null, listPosition=null, modified
- [x] 🟩 Exported from ios-bridge index.ts
- [x] 🟩 Implemented Swift handler in CRDTManager+Tasks.swift
- [x] 🟩 Added `moveTaskToProject` to DatabaseManager.swift (SQL cache update)
- [x] 🟩 Added `MoveToProjectSheet` SwiftUI view with project picker, state/type auto-mapping and override UI, subtask warning
- [x] 🟩 Added "Move to Project..." menu item in TaskDetailView toolbar
- [x] 🟩 iOS build passes, shared tests pass

### Step 2.6: E2E tests for move task

- [x] 🟩 7 Playwright E2E tests, all passing:
  1. Move task with state mapped by name (happy path)
  2. State override when no matching state name
  3. Clears parentTaskId when moving child task
  4. Subtasks stay in original project when parent is moved
  5. Type mapped by name when target has matching type
  6. Type cleared when target has no matching type
  7. Broadcast `task:updated` event includes new `projectSlugPrefix`

### Step 2.8: Bug fix — card not updating after move

- [x] 🟩 SQL now clears `position` and `list_position` on move (was only cleared in CRDT)
- [x] 🟩 Child tasks whose `parentTaskId` is cleared now get `task:updated` broadcasts
- [x] 🟩 `moveTaskToProject` returns `{ task, affectedChildIds }` for handler to broadcast
- [x] 🟩 Added unit test: `should clear position and list_position when moving`
- [x] 🟩 Updated unit test: `should not move subtasks` now verifies `affectedChildIds`
- [x] 🟩 69 unit tests pass, 7 E2E tests pass

### Step 2.9: Update plan docs

- [x] 🟩 Update PLAN.md and PLAN-PHASE-2.md with bug fix details

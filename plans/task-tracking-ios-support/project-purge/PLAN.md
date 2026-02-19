# Project Purge — Implementation Plan

**Overall Progress:** `25%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

## Design Decisions (from Q&A)

1. **Q1 → Option A**: Directly permanently delete tasks (skip soft-delete step), using `skipDeletedCheck: true`
2. **Q2 → Option B**: Hard-delete project row from SQLite after purge (enables slug reuse). CRDT entry remains with `purged: true` for cross-instance sync.
3. **Q3**: Each instance purges tasks it knows locally. Other instances see `purged` flag via CRDT sync, then purge their local tasks and hard-delete the project from their DB.
4. **Q4**: Close-on-archive behavior exists in code but is untested — verify/test it.
5. **Q5**: Update website docs.
6. **Q6**: Both desktop and iOS support purge.
7. **Q7**: Confirmation dialog with task count before purge.
8. **Q8**: No project tombstone in deletion log. `purged` flag syncs via ProjectsDoc CRDT.

## Purge Flow

```
User clicks "Purge" on archived project
  → Confirmation dialog ("Permanently delete N tasks? Cannot be undone.")
  → For each task in project:
      → Record tombstone in deletion log (type=task)
      → Delete physical CRDT files from disk
      → Hard-delete from database (tasks + notes tables)
  → Set purged=true in ProjectsDoc CRDT metadata
  → Hard-delete project row from SQLite (frees slug for reuse)
  → Close project window if open
  → Broadcast project:purged event

Other instances (via sync):
  → See purged=true on project in CRDT
  → Permanently delete all local tasks for that project
  → Hard-delete project row from their SQLite
```

---

## Tasks

### Step 1: Shared Types & CRDT — `purged` flag

- [x] 🟩 **1a.** Write unit tests for `purgeProject` in `projects-doc.test.ts`
  - Test: `purgeProject` sets `purged: true` and `deleted: true` on metadata
  - Test: `extractProject` returns `purged: true` / `purged: false` by default
  - Test: `restoreProject` throws when `purged: true`
  - Test: CRDT sync of purged flag between docs
  - RED: 7 tests fail (purgeProject doesn't exist)
- [x] 🟩 **1b.** Add `purged: boolean` to `Project` interface in `project-types.ts`
- [x] 🟩 **1c.** Implement `purgeProject(projectId)` in `projects-doc.ts`
  - Sets `purged: true` and `deleted: true` on metadata map
  - Updates `modified` timestamp
- [x] 🟩 **1d.** Update `extractProject` to include `purged` field (defaults to `false` for backward compat with existing CRDT data)
  - Also fixed `project-doc.ts` (older single-project CRDT) to include `purged`
- [x] 🟩 **1e.** Update `restoreProject` to reject purged projects (`throw new Error('Cannot restore a purged project')`)
- [x] 🟩 **1f.** Update `createProject` / `createProjectFromData` to initialize `purged: false`
  - GREEN: all 7 new tests pass, all 58 projects-doc tests pass
- [x] 🟩 **1g.** Update database schema: add `purged INTEGER NOT NULL DEFAULT 0` column to projects table, bump SCHEMA_VERSION 23→24
  - Added migration `migrateToVersion24()` in `schema-repository.ts`
  - Updated `schema.test.ts` to expect version 24
- [x] 🟩 **1h.** Update iOS bridge (`project-operations.ts`): add `purged` to `extractProjects`, add `purgeProject` bridge function
  - Added `purged` to `ProjectsInfo` type in `types.ts`
  - Added `purgeProject()` function and exported from `index.ts`
  - Added `purged: false` to `createProject` data
- [x] 🟩 **1i.** Fix pre-existing bug: `syncProjectsToDb` in desktop `project-operations.ts`
  - INSERT now includes `description` and `purged` columns
  - ON CONFLICT UPDATE now includes `deleted`, `description`, and `purged`
  - Also updated `ProjectRow` interface and `buildProjectQuery` SQL in `project-repository.ts` to include `purged`
- [x] 🟩 **1j.** Update PLAN.md

### Step 2: Desktop — Purge Handler

- [x] 🟩 **2a.** Export `permanentlyDeleteTask` from `task-handlers.ts` for reuse by project purge
  - Note: skipping separate unit test for purge handler — the handler is a composition of well-tested primitives (`permanentlyDeleteTask`, `purgeProject`, `hardDeleteProject`). Integration/E2E tests in Steps 4 and 5 will cover the full flow.
- [x] 🟩 **2b.** Add `hardDeleteProject(projectId)` and `getTaskIdsForProject(projectId)` to `project-repository.ts`
  - `hardDeleteProject`: deletes remaining task rows (safety net), then project row (CASCADE handles states, types, boards, columns)
  - `getTaskIdsForProject`: simple `SELECT note_id FROM tasks WHERE project_id = ?`
- [x] 🟩 **2c.** Implement `handlePurgeProject` in `project-handlers.ts`
  - Verifies project exists and is archived (`deleted = true`), not already purged
  - Closes project window if open
  - Enumerates all tasks via `getTaskIdsForProject`
  - For each task: calls `permanentlyDeleteTask(ctx, taskId, true)` (skipDeletedCheck)
  - Sets `purged=true` in CRDT via `projectsDoc.purgeProject(projectId)`
  - Hard-deletes project from SQLite via `projectRepo.hardDeleteProject(projectId)`
  - Broadcasts `project:purged` event with `deletedTaskCount`
  - Returns count of deleted tasks
- [x] 🟩 **2d.** Register IPC handler: `ipcMain.handle('project:purge', handlePurgeProject(ctx))`
  - Also added to `unregisterProjectHandlers`
- [x] 🟩 **2e.** Update PLAN.md
  - All 215 desktop test suites pass (3420 tests), typecheck clean

### Step 3: Desktop — Close Window on Archive (verify/test)

- [x] 🟩 **3a.** Write E2E test: open project window → archive project → verify window closes
  - Added test "should close project window when project is archived" to `project-window.spec.ts`
  - Creates project, opens window, archives via `electronAPI.project.delete()`, verifies window count drops from 2 to 1
- [x] 🟩 **3b.** Verify existing `handleDeleteProject` window-closing code works correctly
  - Existing code in `handleDeleteProject` (project-handlers.ts:248-256) already closes window before soft-deleting
  - GREEN: E2E test passes (100% pass rate on 2 runs)
- [x] 🟩 **3c.** Update PLAN.md

### Step 4: Desktop — Purge UI

- [ ] 🟥 **4a.** Write E2E test: archive project → show archived → click purge → confirm → verify project gone and slug reusable
- [ ] 🟥 **4b.** Add "Purge" button to archived project UI in ProjectsSettings
  - Only visible for archived (deleted) projects
  - Triggers confirmation dialog with task count
  - Calls `window.api.project.purge(projectId)` on confirm
- [ ] 🟥 **4c.** Add IPC type definition for `project:purge` in preload/renderer types
- [ ] 🟥 **4d.** Handle `project:purged` broadcast in renderer to update UI
  - GREEN: E2E test passes
- [ ] 🟥 **4e.** Update PLAN.md

### Step 5: Desktop — Cross-Instance Purge Discovery

- [ ] 🟥 **5a.** Write unit test: when `syncProjectsToDb` encounters a project with `purged: true`, it triggers task purge and project hard-delete
- [ ] 🟥 **5b.** In `syncProjectsToDb` (`project-operations.ts`), detect `purged: true` on a project
  - When detected and project still exists in local DB:
    1. Get all task IDs for the project from DB
    2. For each task: record tombstone, delete physical files, hard-delete from DB (reuse the same deletion helper)
    3. Hard-delete the project from SQLite
    4. Skip the normal upsert for this project
  - Note: this method is on `ProjectCRDTOperations` class which has access to `database` but not full `HandlerContext`. Will need to either:
    - Extract a shared `purgeProjectTasks(db, sdId, projectId)` helper that both `handlePurgeProject` and `syncProjectsToDb` can call, OR
    - Emit an event that the handler layer can act on
  - GREEN: unit test passes
- [ ] 🟥 **5c.** Write multi-instance E2E test: purge on instance A → instance B discovers purged flag → B's tasks and project removed
- [ ] 🟥 **5d.** Update PLAN.md

### Step 6: iOS — Purge Implementation

- [ ] 🟥 **6a.** Write unit tests in `TaskTrackingIntegrationTests.swift`
  - Test: purge project via CRDTManager → tasks removed from DB, project removed from DB
  - RED: tests fail
- [ ] 🟥 **6b.** Add `purged` field to iOS `Project` model and `ProjectRecord`
- [ ] 🟥 **6c.** Update iOS database queries to handle `purged` column
- [ ] 🟥 **6d.** Add `purgeProject` method to `CRDTManager+Projects.swift`
  - Enumerate tasks for project from DB
  - For each: call `permanentlyDeleteNote(noteId:sdId:)` (handles task tombstone + file deletion)
  - Call bridge `purgeProject` (sets purged in CRDT)
  - Hard-delete project from iOS database
  - GREEN: tests pass
- [ ] 🟥 **6e.** Update PLAN.md

### Step 7: iOS — Purge UI

- [ ] 🟥 **7a.** Write UI test in `TaskTrackingUITests.swift`: archive → show archived → purge → confirm → verify gone
- [ ] 🟥 **7b.** Add purge action to archived projects in `ProjectListView.swift`
  - Show confirmation alert with task count
  - Call `CRDTManager.purgeProject()` on confirm
- [ ] 🟥 **7c.** GREEN: UI test passes
- [ ] 🟥 **7d.** Update PLAN.md

### Step 8: iOS — Cross-Instance Purge Discovery

- [ ] 🟥 **8a.** Write unit test: when iOS sync encounters a project with `purged: true` in CRDT, it purges local tasks and removes the project
- [ ] 🟥 **8b.** In iOS sync path (where CRDT project updates are applied to DB), detect `purged: true`
  - When detected: permanently delete all local tasks for that project, hard-delete project from DB
  - This mirrors Step 5b for desktop
  - GREEN: test passes
- [ ] 🟥 **8c.** Update PLAN.md

### Step 9: Website Documentation

- [ ] 🟥 **9a.** Update `website/features/tasks-projects.md`
  - Add "Project Purge" section describing archive vs purge, irreversibility, cross-instance behavior
  - Update platform feature lists (desktop + iOS)
- [ ] 🟥 **9b.** Update PLAN.md

### Step 10: Final CI & Review

- [ ] 🟥 **10a.** Run full CI (format, lint, typecheck, test)
- [ ] 🟥 **10b.** Code review
- [ ] 🟥 **10c.** Update PLAN.md with final status

---

## Deferred Items

None

---

## Design Compliance (Phase 3 Critique)

### Documents Reviewed

1. **`ADR/Storage_Implementation_Tenets.md`**
   - Deletion log format: `{type}|{type_id}|{timestamp}|{vector_clock_json}` ✓ (task tombstones follow this)
   - Vector clock recorded before deletion ✓ (reusing `permanentlyDeleteTask` which already does this)
   - Physical file existence is ground truth ✓ (physical task directories are deleted)
   - Deletion wins on concurrent operations ✓ (task tombstones use existing mechanism)
   - Single writer per file ✓ (each instance writes its own deletion log)
   - Sharded paths for tasks: `{SD}/tasks/{first}/{second}/{taskId}/` ✓ (reusing existing deletion helpers)

2. **`ADR/storage/format-design.md`**
   - Projects are singleton storage: `{SD}/projects/` ✓ (purged flag in ProjectsDoc CRDT, not a separate file)
   - Deletion log at `{SD}/deleted/{profileId}.{instanceId}.{timestamp}.log` ✓
   - No new file types introduced ✓
   - 26-char Crockford base32 IDs ✓ (no new ID generation needed)

3. **`ADR/storage/yjs-sync-architecture.md`**
   - CRDT is source of truth for project metadata ✓ (`purged` flag stored in Yjs doc)
   - DB is a cache, synced from CRDT ✓ (syncProjectsToDb handles propagation)
   - Cross-instance discovery via CRDT updates ✓ (other instances see `purged: true` when ProjectsDoc syncs)

### Violations Found and Addressed

1. **Pre-existing: `syncProjectsToDb` missing columns** — INSERT/UPDATE SQL in `project-operations.ts:161` is missing `description`, `deleted` (in ON CONFLICT UPDATE), and will need `purged`. Fixed in Step 1i.

### Critique Notes

1. **Ordering**: Steps are correctly ordered. Shared types/CRDT (1) before desktop implementation (2-5) before iOS (6-8). Tests before implementation in each step.

2. **Feedback loop**: Step 2 gets us to something testable on desktop without UI (IPC handler callable from tests). Step 3 validates archive behavior early. Step 4 adds UI for manual testing.

3. **Step 5 complexity**: The `syncProjectsToDb` method is on `ProjectCRDTOperations` class which has `this.database` but not the full `HandlerContext` needed by `permanentlyDeleteTask`. Solution: extract a shared helper that takes a database adapter and deletion logger, callable from both paths.

4. **TDD compliance**: All steps follow RED → GREEN pattern. Tests written before implementation.

5. **Step 8 was missing test**: Added 8a for iOS cross-instance purge discovery test.

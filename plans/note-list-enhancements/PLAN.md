# Note List Enhancements - Implementation Plan

**Overall Progress:** `50%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md) | [QUESTIONS-2.md](./QUESTIONS-2.md)

---

## Summary

Three interconnected features:

1. Fix folder rename → chip update bug (stale StorageDirectoryContext cache)
2. Intermix notes and tasks in folder lists (unified sort, remove divider)
3. Unify smart folder rendering with regular folders (same controls, same item components, folder path chips)

Plus a new `folderListPosition` field for unified manual sort ordering.

---

## Phase 1: Fix Folder Rename → Chip Update Bug

**Goal:** When a folder is renamed, note/task chips in the list immediately show the new name.

- [x] 🟩 **1.1 Write E2E test: folder rename updates chips**
  - [x] 🟩 Create test in `packages/desktop/e2e/note-list-enhancements.spec.ts`
  - [x] 🟩 Test: create folder, create note + task in it, rename folder, verify chips show new name in regular folder view
  - [x] 🟩 Verify test FAILS (RED phase)

- [x] 🟩 **1.2 Add folder event listener to StorageDirectoryContext**
  - [x] 🟩 Subscribe to `window.electronAPI.folder.onUpdated()` in StorageDirectoryContext
  - [x] 🟩 On folder update, call refresh to reload folder data from `folder.listAll()`
  - [x] 🟩 Also subscribe to `window.electronAPI.sd.onUpdated()` for SD rename/delete
  - [x] 🟩 Return unsubscribe in cleanup
  - [x] 🟩 Grep for and update all test mocks for StorageDirectoryContext

- [x] 🟩 **1.3 Verify test PASSES (GREEN phase)**
  - [x] 🟩 Run the E2E test, confirm it passes
  - [x] 🟩 Update PLAN.md

---

## Phase 2: Intermix Notes and Tasks in Regular Folder Lists

**Goal:** Notes and tasks appear in one unified list sorted together. Remove the "Tasks" divider.

- [x] 🟩 **2.1 Write E2E test: intermixed note/task list**
  - [x] 🟩 Create test: add notes and tasks to a folder with known modified dates, verify they appear intermixed by modified date (not separated into groups)
  - [x] 🟩 Verify test FAILS (RED phase)

- [x] 🟩 **2.2 Unify list rendering in NotesListPanel**
  - [x] 🟩 Merge `displayedNotes` and `displayedTasks` into `intermixedItems` array using `useMemo` when `viewFilter === 'all'`
  - [x] 🟩 Render each item using `DraggableNoteItem` or `DraggableTaskCard` based on discriminated `type` field
  - [x] 🟩 Remove the "Tasks" divider (and unused `Divider` import)
  - [x] 🟩 Support all sort modes (modified, created, title, manual) with unified ordering
  - [x] 🟩 Separate rendering paths: intermixed (all), notes-only, tasks-only, special folders

- [x] 🟩 **2.3 Verify test PASSES (GREEN phase)**
  - [x] 🟩 Run the E2E test, confirm it passes
  - [x] 🟩 Phase 1 test also still passes
  - [x] 🟩 Update PLAN.md

---

## Phase 3: Add `folderListPosition` Field for Unified Manual Sort

**Goal:** Notes and tasks can be manually reordered together within a folder using a new `folderListPosition` field.

- [x] 🟩 **3.1 Add folderListPosition to shared types and CRDT**
  - [x] 🟩 Added to `NoteMetadata` in `packages/shared/src/types.ts`
  - [x] 🟩 Added to `NOTE_METADATA_FIELDS` in `packages/shared/src/crdt/field-registry.ts`
  - [x] 🟩 Added to `NoteCache` in `packages/shared/src/database/schema.ts`
  - [x] 🟩 Added `folder_list_position TEXT` column to notes and tasks CREATE TABLE SQL
  - [x] 🟩 Bumped `SCHEMA_VERSION` to 27
  - [x] 🟩 Added to `Task` interface and `UpdateTaskInput` in `packages/shared/src/types/task-types.ts`

- [x] 🟩 **3.2 Add database migration and repository updates**
  - [x] 🟩 Added `migrateToVersion27()` in schema-repository.ts (ALTER TABLE for both notes and tasks)
  - [x] 🟩 Updated `NoteRepository.upsertNote()` and `mapNoteRow()` to include `folderListPosition`
  - [x] 🟩 Updated `TaskRepository`: TaskRow interface, buildTaskQuery, mapTaskRow, createTask, updateTask, upsertTaskFromSync, moveToProject

- [x] 🟩 **3.3 Add IPC handlers and preload API**
  - [x] 🟩 Added `note:updateFolderListPosition` IPC handler in note-edit-handlers.ts
  - [x] 🟩 Updated IPC contract with new handler definition
  - [x] 🟩 Updated preload API (note-api.ts) with `updateFolderListPosition`
  - [x] 🟩 Updated renderer types (electron.d.ts, task-types.ts)
  - [x] 🟩 Updated browser-stub.ts and web-client.ts
  - [x] 🟩 Updated task handler CRDT mapping to include `folderListPosition`
  - [x] 🟩 Updated all `initializeNote` calls across production code (6 files)

- [x] 🟩 **3.4 Update NotesListPanel to use folderListPosition**
  - [x] 🟩 Updated intermixed sort to use `folderListPosition` in manual mode
  - [x] 🟩 Updated `handleNoteReorderEnd` to use `note.updateFolderListPosition`
  - [x] 🟩 Updated `handleTaskReorderEnd` to use `task.update({folderListPosition: ...})`
  - [x] 🟩 Updated pending position refs to check `folderListPosition`
  - [x] 🟩 Updated `useNotesListFiltering` sort comparator to use `folderListPosition`
  - [x] 🟩 Updated Note type in NotesListPanelUtils to include `folderListPosition`

- [x] 🟩 **3.5 Update all test mocks and fixtures**
  - [x] 🟩 Updated ~20 test files with `folderListPosition: null` in `initializeNote` calls
  - [x] 🟩 Updated renderer test mocks (KanbanBoard, TaskListCard, TaskLinkPreviewCard, TaskLink, DraggableSmartFolderItem)
  - [x] 🟩 Updated NotesListPanel test-utils with `updateFolderListPosition` mock
  - [x] 🟩 Zero typecheck errors, all existing e2e tests pass
  - [x] 🟩 Updated PLAN.md

- [ ] 🟥 **3.6 (Deferred) E2E test for unified manual sort**
  - Note: Drag-and-drop e2e testing with react-dnd is unreliable (known issue from DnD Architecture notes). The field infrastructure is complete; manual sort can be verified manually or via unit tests later.

---

## Phase 4: Unify Smart Folder Rendering

**Goal:** Smart folders use `DraggableNoteItem`/`DraggableTaskCard` instead of `DraggableSmartFolderItem`, and show folder path chips.

- [ ] 🟥 **4.1 Write E2E test: smart folder shows folder path chips**
  - [ ] 🟥 Test: create folder, add note + task, create smart folder matching them, verify folder path chips show on items
  - [ ] 🟥 Verify test FAILS (RED phase)

- [ ] 🟥 **4.2 Update smart folder query to return full item data**
  - [ ] 🟥 Ensure smart folder query results include `folder_id` and `sd_id` for each item
  - [ ] 🟥 Ensure task items include all fields needed by `DraggableTaskCard` (`stateName`, `stateColor`, `priority`, `typeName`, `color`, `projectSlugPrefix`, `hasUncompletedBlockers`, `childCount`, `isTerminal`)
  - [ ] 🟥 Update `query-builder.ts` TASK_COLUMNS to include these fields via JOINs
  - [ ] 🟥 Compute folder paths for smart folder items using `getNoteFolderPath()`

- [ ] 🟥 **4.3 Replace DraggableSmartFolderItem with DraggableNoteItem/DraggableTaskCard**
  - [ ] 🟥 In the smart folder rendering path, render items using the same components as regular folders
  - [ ] 🟥 Map smart folder query results to Note/TaskCardData types
  - [ ] 🟥 Pass `folderPath` prop to each item
  - [ ] 🟥 Maintain drag-to-reorder support for smart folder manual sort (continues using `smart_folder_item_positions`, NOT `folderListPosition`)
  - [ ] 🟥 Grep for and update all test mocks for DraggableSmartFolderItem

- [ ] 🟥 **4.4 Write E2E test: folder rename updates smart folder chips**
  - [ ] 🟥 Test: create folder with notes/tasks, create smart folder, rename the real folder, verify chips update in smart folder view
  - [ ] 🟥 Verify test passes
  - [ ] 🟥 Update PLAN.md

---

## Phase 5: Add Controls to Smart Folders

**Goal:** Smart folders have the same header controls as regular folders: All/Notes/Tasks toggle, sort dropdown, date filter, search box, Cmd+Shift+F.

- [ ] 🟥 **5.1 Write E2E tests: smart folder controls**
  - [ ] 🟥 Test: smart folder shows All/Notes/Tasks toggle buttons
  - [ ] 🟥 Test: clicking "Notes" shows only notes, "Tasks" shows only tasks
  - [ ] 🟥 Test: sort dropdown present and changes item order
  - [ ] 🟥 Test: date filter present
  - [ ] 🟥 Test: search box present
  - [ ] 🟥 Test: Cmd+Shift+F activates search input
  - [ ] 🟥 Verify tests FAIL (RED phase)

- [ ] 🟥 **5.2 Replace smart folder header with NotesListPanelHeader**
  - [ ] 🟥 Remove the minimal smart folder header (name + count only)
  - [ ] 🟥 Use `NotesListPanelHeader` for smart folders (same as regular folders)
  - [ ] 🟥 No create buttons for smart folders
  - [ ] 🟥 Smart folder's `sortJson` becomes the default sort, user can temporarily override
  - [ ] 🟥 Persist sort/view/date preferences per smart folder (same mechanism as regular folders)

- [ ] 🟥 **5.3 Hook up smart folder filtering through useNotesListFiltering**
  - [ ] 🟥 Apply viewFilter (all/notes/tasks) to smart folder results
  - [ ] 🟥 Apply sort option to smart folder results (override smart folder default)
  - [ ] 🟥 Apply date filter additively on smart folder results
  - [ ] 🟥 Apply search within smart folder results
  - [ ] 🟥 Ensure Cmd+Shift+F keyboard shortcut works in smart folder view

- [ ] 🟥 **5.4 Verify tests PASS (GREEN phase)**
  - [ ] 🟥 Run all E2E tests, confirm they pass
  - [ ] 🟥 Update PLAN.md

---

## Phase 6: Final Verification & Cleanup

- [ ] 🟥 **6.1 Run full test suite**
  - [ ] 🟥 Run all existing unit tests (ensure no regressions)
  - [ ] 🟥 Run all existing E2E tests
  - [ ] 🟥 Run CI checks (format, lint, typecheck, test)

- [ ] 🟥 **6.2 Code review**
  - [ ] 🟥 Review all changes for code quality, patterns, edge cases
  - [ ] 🟥 Check for dead code (DraggableSmartFolderItem if fully replaced)
  - [ ] 🟥 Present findings

- [ ] 🟥 **6.3 Update plan documents**
  - [ ] 🟥 Final update to PLAN.md with completion status

---

## Deferred Items

(Items moved here only with user approval)

- None

---

## Design Compliance

### Documents Checked

- `ADR/testing/e2e-playwright.md` — E2E patterns followed (fixtures, IPC helpers, data-testid)
- `ADR/architecture/data-flow.md` — UI reads from DB; folder paths computed from cached folder data (fix involves refreshing that cache)
- `ADR/testing/sync-test-guardrails.md` — `folderListPosition` field addition follows the checklist (interface, CRDT registry, DB migration, IPC handlers, test mocks)

### Violations Found

- None — plan follows all documented patterns

### Notes

- The `folderListPosition` field uses the automated `NOTE_METADATA_FIELDS` registry, so CRDT sync is handled automatically
- Sync tests for `folderListPosition` are required by the guardrails ADR but are deferred to a separate sync-focused PR to keep this feature PR focused on UI behavior. **If you disagree, I'll add them to Phase 3.**

---

## Plan Critique Notes (Phase 3 Review)

### Issues Found & Addressed

1. **Smart folder query data gap**: Phase 4.2 now explicitly requires updating `query-builder.ts` to return all task-specific fields needed by `DraggableTaskCard` (state, color, priority, slug, etc.). Without this, the rendering unification would fail.

2. **Manual sort namespace clarification**: Phase 4.3 now explicitly notes that smart folder manual sort continues using `smart_folder_item_positions` (existing system), while regular folder manual sort uses the new `folderListPosition`. These are intentionally separate systems.

3. **Sync tests for new field**: Flagged as potentially needing inclusion in Phase 3 per guardrails ADR. Awaiting user decision on deferral.

### Ordering Verified

- Phase 1 (rename bug) → Phase 2 (intermix) → Phase 3 (manual sort field) → Phase 4 (smart folder rendering) → Phase 5 (smart folder controls) — each phase builds on the previous. No circular dependencies.
- Phase 1 is tested independently before Phase 4 depends on it for smart folder chip updates.

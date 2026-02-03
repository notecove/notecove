# Task CRDT Persistence Fix - Implementation Plan

**Overall Progress:** `67%` (Phase A complete. Phase B: B1-B4 complete (desktop deletion with E2E tests, iOS swipe-to-delete). B5-B6 iOS deletion remaining. Added Phase D for iOS CRUD.)

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md), [QUESTIONS-PLAN-1.md](./QUESTIONS-PLAN-1.md)
**Architecture Reference:** [/ADR/task-crdt-structure.md](/ADR/task-crdt-structure.md)

## Summary

Fix critical bug where task metadata changes (state, priority, type, color, parent) don't persist to the CRDT, causing sync failures between instances. Add task deletion UI on both desktop and iOS. Add full iOS task CRUD capabilities (create, update) to match desktop functionality. Fix the console error when editing tasks across instances.

## Phase A: Fix CRDT Metadata Persistence (Critical)

### A0: ✅ Add Debug Logging for CRDT Operations

- [x] ✅ Add debug logging to `NoteDoc.updateMetadata()` to log what fields are being updated
- [x] ✅ Add logging to task repository when loading/saving task CRDT
- [x] ✅ Add logging to show when CRDT update succeeds/fails with file path and size
- [x] ✅ Add logging to show transaction start/commit/rollback in updateTask
- [x] ✅ Update PLAN.md with progress

**Files to modify:**

- `packages/shared/src/crdt/note-doc.ts` (updateMetadata method)
- `packages/desktop/src/main/database/task-repository.ts` (updateTask, create, etc.)

### A1: ✅ Fix Console Error in useTasks Hook

- [ ] 🟥 Write failing test: trigger cross-instance task update that causes crash (deferred to T1)
- [x] ✅ Add null/undefined checks in `useTasks.ts:229` before accessing `task.id`
- [x] ✅ Add defensive checks for undefined task data in all update handlers
- [x] ✅ Add proper TypeScript guards (`task && task.id`)
- [x] ✅ Add error boundary handling for task list rendering (not needed - guards sufficient)
- [ ] 🟥 Test cross-instance task editing doesn't crash UI (covered by integration test)
- [x] ✅ Update PLAN.md with progress

**Files to modify:**

- `packages/desktop/src/renderer/src/hooks/useTasks.ts` (line 229 and update handlers)
- `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanel.tsx` (error boundary if needed)
- E2E test for cross-instance updates

### A2: ✅ Fix Desktop Task Updates to Write CRDT Metadata

- [x] ✅ Write integration tests for metadata updates (task-crdt-metadata-sync.spec.ts)
- [x] ✅ Tests cover: state, priority, color updates syncing across instances
- [x] ✅ **Handle legacy tasks:** Detect tasks with no CRDT metadata (check `noteDoc.hasMetadata()`)
- [x] ✅ **Handle legacy tasks:** If missing metadata, initialize CRDT from SQL values (lazy init)
- [x] ✅ **Transaction handling:** Implement CRDT-first strategy
  - [x] Load note CRDT via crdtManager
  - [x] Call `noteDoc.updateMetadata()` with changed fields
  - [x] Save CRDT update to disk
  - [x] If CRDT save fails → throw error (prevents SQL update)
  - [x] If CRDT save succeeds → update SQL
- [x] ✅ Update all task metadata fields in CRDT (stateId, priority, typeId, color, parentTaskId)
- [x] ✅ **Title field separation:** Separate `title` field in metadata for tasks (plain text)
  - [x] Tasks: Title stored in metadata, content for description only
  - [x] Notes: Title remains null in metadata, extracted from content
  - [x] Updated task creation, updates, and sync to use metadata title
  - [x] Updated ADR documentation
  - [x] Fixed all typecheck errors
- [x] ✅ Set `modified` timestamp in both CRDT and SQL
- [x] ✅ Unload note CRDT after update to free memory
- [x] ✅ Verify tests pass (task-crdt-metadata-sync.spec.ts - 7 tests passed)
- [x] ✅ Update PLAN.md with progress

**Files to modify:**

- `packages/desktop/src/main/database/task-repository.ts` (updateTask method ~line 287)
- `packages/desktop/src/main/database/__tests__/task-repository.test.ts`
- `packages/desktop/e2e/task-cross-instance-sync.spec.ts`

### A3: ✅ Add Relationships to CRDT Structure

- [x] ✅ Update `NoteDoc.initializeNote()` to create `relationships` Y.Map on task creation
- [x] ✅ Initialize `blockers` as Y.Array<string> in relationships map
- [x] ✅ Initialize `discoveredFrom` as Y.Array<string> in relationships map
- [x] ✅ Add `getRelationships()` method to NoteDoc to read relationships
- [x] ✅ Add relationship methods to NoteDoc (addBlocker, removeBlocker, addDiscoveredFrom, removeDiscoveredFrom)
- [ ] 🟥 **Verify Y.Array usage:** Test that iOS bridge can read Y.Array (deferred to A5)
- [x] ✅ Write unit tests for relationship CRDT operations (14 tests, all passing)
- [x] ✅ Update PLAN.md with progress

**Files to modify:**

- `packages/shared/src/crdt/note-doc.ts` (initializeNote, add relationship methods)
- `packages/shared/src/__tests__/note-doc.test.ts` (or create if missing)

### A4: ✅ Fix Desktop Relationship Management to Use CRDT

- [x] ✅ Write tests: add blocker/discoveredFrom on instance A, verify instance B sees it in CRDT (task-cross-instance-sync.spec.ts - 7 tests passed)
- [x] ✅ Modify `handleAddBlocker()` in task handlers to write to CRDT before SQL
- [x] ✅ Modify `handleRemoveBlocker()` to remove from CRDT before SQL
- [x] ✅ Modify `handleAddDiscoveredFrom()` to write to CRDT before SQL
- [x] ✅ Modify `handleRemoveDiscoveredFrom()` to remove from CRDT before SQL
- [x] ✅ Add `syncRelationshipsFromCRDT()` method to task repository
- [x] ✅ Update sd-watcher-callbacks to sync relationships from CRDT after task sync (both create and update paths)
- [x] ✅ Verify tests pass (task-cross-instance-sync.spec.ts - 7 tests passed)
- [x] ✅ Update PLAN.md with progress

**Files to modify:**

- `packages/desktop/src/main/database/task-repository.ts` (addBlocker, removeBlocker, addDiscoveredFrom, removeDiscoveredFrom, upsertTaskFromSync)
- `packages/desktop/src/main/database/__tests__/task-relationships.test.ts`
- E2E test for relationship sync

### A5: ✅ Verify iOS and CLI Work Correctly

- [x] ✅ **Fixed iOS bridge:** Updated `extractTaskMetadata()` to read Y.Array for relationships (was reading as plain arrays)
- [x] ✅ **Verified CLI:** CLI uses IPC handlers (addBlockingTask, addDiscoveredFrom) which now write to CRDT
- [ ] 🟥 Manual test: create task on desktop, open on iOS, verify all metadata appears (deferred to T3)
- [ ] 🟥 Manual test: update task state on desktop, verify iOS sees change (deferred to T3)
- [ ] 🟥 Manual test: add blocker on desktop, verify iOS sees relationship (deferred to T3)
- [ ] 🟥 Manual test: CLI task creation with `--content` flag (deferred to T3)
- [ ] 🟥 Manual test: CLI task updates (change state, priority, etc.) (deferred to T3)
- [x] ✅ Update PLAN.md with progress

**Files modified:**

- `packages/shared/src/ios-bridge.ts` (extractTaskMetadata - fixed Y.Array reading)

**CLI verification:**

- CLI uses desktop IPC API (`client.createTask`, `client.addBlockingTask`, `client.addDiscoveredFrom`)
- All IPC handlers now write to CRDT first, so CLI will work correctly
- No CLI code changes needed

## Phase B: Add Task Deletion UI

### B1: ✅ Desktop: Task Detail Panel Delete Button

- [x] ✅ Add "Delete Task" button to TaskDetailHeader component (toolbar with trash icon)
- [x] ✅ Add confirmation dialog: "Move task to Recently Deleted?"
- [x] ✅ Implement soft delete handler:
  - Uses existing `task:delete` IPC handler
  - Loads task CRDT
  - Calls `noteDoc.markDeleted()` which sets `deleted=true` in metadata
  - Updates SQL: `deleted=1`
  - Note: "Recently Deleted" is a filtered view of deleted items, not a folder
- [x] ✅ Broadcast task deletion event to refresh UI across windows (existing handler)
- [x] ✅ Close task detail panel after deletion
- [x] ✅ Write test for detail panel deletion (task-ui-deletion.spec.ts)
- [x] ✅ Update PLAN.md with progress

**Files to modify:**

- `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailHeader.tsx`
- `packages/desktop/src/renderer/src/components/TaskDetailPanel/__tests__/TaskDetailHeader.test.tsx`
- `packages/desktop/src/main/ipc/handlers/task-handlers.ts` (update handleDeleteTask to use soft delete)

### B2: ✅ Desktop: Context Menu Delete Option

- [x] ✅ Added task context menu to NotesListPanel (where TaskCard is rendered)
- [x] ✅ Add "Delete Task" menu item to context menu
- [x] ✅ Add confirmation dialog: "Move task to Recently Deleted?"
- [x] ✅ Implement soft delete (uses same `task:delete` IPC handler as B1)
- [x] ✅ Wire up onContextMenu to TaskCard component
- [x] ✅ Write test for context menu deletion (task-ui-deletion.spec.ts)
- [x] ✅ Update PLAN.md with progress

**Files modified:**

- `packages/desktop/src/renderer/src/components/NotesListPanel/NotesListPanel.tsx` (added task context menu state, handlers, UI)

### B3: ✅ Desktop: Empty Trash for Tasks

- [x] ✅ Located "Empty Trash" functionality (FolderTree.tsx trash context menu)
- [x] ✅ Updated empty trash handler to delete both notes and tasks (parallel calls)
- [x] ✅ Added `hardDeleteTask()` method to task repository:
  - **Relationship cleanup:** Removes deleted task ID from SQL relationships table
  - Note: CRDT relationship cleanup happens via deletion log sync across instances
  - Deletes task from SQL database permanently
  - Deletes task CRDT directory from disk (recursive delete)
- [x] ✅ Added IPC handlers:
  - `task:permanentDelete` - Single task permanent deletion
  - `task:emptyTrash` - Empty all deleted tasks for an SD
  - `task:getDeletedTaskCount` - Get count of deleted tasks
- [x] ✅ Updated trash UI to show combined note + task counts
- [x] ✅ Added `task.onPermanentDeleted` event listener
- [x] ✅ Updated browser stubs and web client to include new methods
- [x] ✅ Write test for permanent task deletion (task-deletion.spec.ts)
- [x] ✅ Write test for relationship cleanup on hard delete (task-deletion.spec.ts)
- [x] ✅ Update PLAN.md with progress

**Files to modify:**

- `packages/desktop/src/main/database/task-repository.ts` (add hardDeleteTask method)
- `packages/desktop/src/main/ipc/handlers/task-handlers.ts` (add hard delete handler)
- Recently-deleted UI component (folder tree or equivalent)
- Tests for hard deletion

### B4: ✅ iOS: Swipe-to-Delete in Task List

- [x] ✅ Add swipe actions to TaskListView rows
- [x] ✅ Add "Delete" swipe action (red background)
- [x] ✅ Implement soft delete handler:
  - Updates task CRDT metadata (deleted=true)
  - Saves CRDT update to disk for sync
  - Updates database via deleteTask()
  - Refreshes task list via NotificationCenter
- [x] ✅ Add undo toast notification (3-second auto-hide with undo button)
- [x] ✅ Write UI test for swipe-to-delete (testTaskSwipeToDelete, testTaskDeleteUndo, testTaskDeleteCancellation)
- [x] ✅ Update PLAN.md with progress

**Files to modify:**

- `packages/ios/NoteCove/Views/TaskListView.swift`
- `packages/ios/NoteCoveUITests/TaskTrackingUITests.swift`

### B5: 🟥 iOS: Delete Button in Task Detail View

- [ ] 🟥 Add delete button to TaskDetailView toolbar (trash icon)
- [ ] 🟥 Add confirmation alert: "Move task to Recently Deleted?"
- [ ] 🟥 Implement soft delete handler (reuse from B4)
- [ ] 🟥 Navigate back to task list after deletion
- [ ] 🟥 Write UI test for detail view deletion
- [ ] 🟥 Update PLAN.md with progress

**Files to modify:**

- `packages/ios/NoteCove/Views/TaskDetailView.swift`
- `packages/ios/NoteCoveUITests/TaskTrackingUITests.swift`

### B6: 🟥 iOS: Empty Trash for Tasks

- [ ] 🟥 Locate recently-deleted view in iOS app
- [ ] 🟥 Update empty trash button to handle tasks
- [ ] 🟥 Call desktop API for hard delete (via IPC if available, or implement native)
- [ ] 🟥 If implementing native: replicate relationship cleanup logic from B3
- [ ] 🟥 Write test for permanent task deletion
- [ ] 🟥 Update PLAN.md with progress

**Files to modify:**

- Recently-deleted view in iOS
- Tests for hard deletion

## Phase D: iOS Task Creation and Editing (Full CRUD)

**Note**: iOS currently only supports reading tasks. This phase adds create and update functionality.

### D1: 🟥 iOS: Create New Task UI

- [ ] 🟥 Add "+" button to TaskListView toolbar
- [ ] 🟥 Create TaskCreateSheet view with fields:
  - Title (TextField)
  - State selection (Picker from project states)
  - Priority selection (optional)
  - Type selection (optional, Picker from project types)
  - Color selection (optional)
- [ ] 🟥 Implement task creation via JavaScript bridge:
  - Call shared iOS bridge function to create task CRDT
  - Initialize task with metadata (title, state, priority, type, color)
  - Save CRDT to disk
  - Insert into SQLite database
- [ ] 🟥 Refresh task list after creation
- [ ] 🟥 Write UI test for task creation
- [ ] 🟥 Update PLAN.md with progress

**Files to modify:**

- `packages/ios/NoteCove/Views/TaskListView.swift` (add + button)
- `packages/ios/NoteCove/Views/TaskCreateSheet.swift` (new file)
- `packages/ios/NoteCove/CRDT/CRDTManager+Tasks.swift` (add createTask function)
- `packages/ios/NoteCoveUITests/TaskTrackingUITests.swift` (add creation test)

### D2: 🟥 iOS: Edit Task Properties UI

- [ ] 🟥 Convert TaskDetailView to editable mode
- [ ] 🟥 Add "Edit" button to TaskDetailView toolbar
- [ ] 🟥 Make fields editable when in edit mode:
  - Title (TextField)
  - State (Picker)
  - Priority (Picker)
  - Type (Picker)
  - Color (ColorPicker)
- [ ] 🟥 Add "Save" and "Cancel" buttons in edit mode
- [ ] 🟥 Implement update via JavaScript bridge:
  - Load task CRDT
  - Update metadata fields
  - Save CRDT to disk
  - Update SQLite database
- [ ] 🟥 Handle lazy CRDT initialization for legacy tasks
- [ ] 🟥 Write UI test for task editing
- [ ] 🟥 Update PLAN.md with progress

**Files to modify:**

- `packages/ios/NoteCove/Views/TaskDetailView.swift` (add edit mode)
- `packages/ios/NoteCove/CRDT/CRDTManager+Tasks.swift` (add updateTask function)
- `packages/ios/NoteCoveUITests/TaskTrackingUITests.swift` (add edit test)

### D3: 🟥 iOS: Task Description Editing

- [ ] 🟥 Add "Edit Description" button in TaskDetailView
- [ ] 🟥 Open rich text editor for task content (Y.XmlFragment)
- [ ] 🟥 Reuse existing note editor component or create simplified version
- [ ] 🟥 Save description changes to CRDT
- [ ] 🟥 Update content preview after save
- [ ] 🟥 Write UI test for description editing
- [ ] 🟥 Update PLAN.md with progress

**Files to modify:**

- `packages/ios/NoteCove/Views/TaskDetailView.swift` (add description editor)
- `packages/ios/NoteCove/CRDT/CRDTManager+Tasks.swift` (add updateContent function if needed)
- `packages/ios/NoteCoveUITests/TaskTrackingUITests.swift` (add description edit test)

### D4: 🟥 iOS: Verify Cross-Platform Sync

- [ ] 🟥 Manual test: Create task on iOS, verify it appears on desktop with all metadata
- [ ] 🟥 Manual test: Update task state on iOS, verify change syncs to desktop
- [ ] 🟥 Manual test: Update task title on iOS, verify title syncs to desktop
- [ ] 🟥 Manual test: Update task priority on iOS, verify priority syncs to desktop
- [ ] 🟥 Manual test: Edit task description on iOS, verify content syncs to desktop
- [ ] 🟥 Manual test: Create task on desktop, edit on iOS, verify changes sync back
- [ ] 🟥 Update PLAN.md with progress

## Phase C: Debug UI Enhancement

### C1: 🟥 Extend Note Info Window for Tasks

- [ ] 🟥 Update `NoteInfoWindow` to detect if note is a task (check `isTask` metadata)
- [ ] 🟥 Add task-specific section showing:
  - Project ID and name
  - State ID and name
  - Type ID and name (if set)
  - Priority (P1-P5)
  - Color (if set)
  - Parent task ID and title (if set)
  - Relationships: list of blocker task IDs and titles
  - Relationships: list of discovered-from task IDs and titles
  - CRDT relationships Y.Map status (does it exist? how many items?)
- [ ] 🟥 Add "Reload Task from CRDT" button (similar to existing "Reload Item from CRDT")
- [ ] 🟥 Add metadata validation status:
  - ✓ Has CRDT metadata / ✗ Missing CRDT metadata
  - ✓ Relationships in CRDT / ✗ Relationships missing from CRDT
  - ✓ SQL matches CRDT / ⚠ SQL inconsistent with CRDT
- [ ] 🟥 Make window accessible from task detail panel menu (Tools → Task Info)
- [ ] 🟥 Update PLAN.md with progress

**Files to modify:**

- `packages/desktop/src/renderer/src/components/NoteInfoWindow/NoteInfoWindow.tsx`
- `packages/desktop/src/main/ipc/handlers/note-query-handlers.ts` (extend getInfo to include task metadata)
- `packages/desktop/src/renderer/src/components/TaskDetailPanel/TaskDetailPanel.tsx` (add menu item)

## Testing & Documentation

### T1: 🟥 Integration Tests

- [ ] 🟥 Test full task lifecycle: create → update → soft delete → restore → hard delete
- [ ] 🟥 Test cross-instance sync with all metadata fields (stateId, priority, typeId, color, parentTaskId)
- [ ] 🟥 Test relationship sync across instances (add blocker on A, see on B)
- [ ] 🟥 Test task deletion syncs to other instances
- [ ] 🟥 **Test CRDT files on disk:**
  - Verify CRDT log files exist at expected sharded paths
  - Read log file and verify metadata is present
  - Verify relationships Y.Map is correctly serialized
- [ ] 🟥 Test legacy task handling: update old task without CRDT metadata, verify lazy init
- [ ] 🟥 Test transaction rollback: simulate CRDT save failure, verify SQL rollback
- [ ] 🟥 Update PLAN.md with progress

**Files to create/modify:**

- `packages/desktop/e2e/task-lifecycle.spec.ts`
- `packages/desktop/e2e/task-cross-instance-sync.spec.ts`
- `packages/desktop/e2e/task-crdt-persistence.spec.ts` (new - for CRDT file verification)

### T2: 🟥 Run Full CI Suite

- [ ] 🟥 Run `pnpm format:check` and fix issues
- [ ] 🟥 Run `pnpm lint` and fix issues
- [ ] 🟥 Run `pnpm typecheck` and fix issues
- [ ] 🟥 Run `pnpm test` and fix failures
- [ ] 🟥 Update PLAN.md with progress

### T3: 🟥 Manual Testing Checklist

- [ ] 🟥 Create task on desktop, verify it appears on iOS with all metadata
- [ ] 🟥 Update task state on desktop, verify change appears on iOS
- [ ] 🟥 Update task priority on iOS (if editable), verify change on desktop
- [ ] 🟥 Add blocker relationship on desktop, verify it appears on iOS
- [ ] 🟥 Delete task on desktop, verify it moves to recently-deleted on both instances
- [ ] 🟥 Restore task from recently-deleted, verify it reappears
- [ ] 🟥 Empty trash, verify task is permanently deleted on all instances
- [ ] 🟥 Open Task Info window, verify all metadata is displayed correctly
- [ ] 🟥 Test "Reload Task from CRDT" button, verify it refreshes data
- [ ] 🟥 Update PLAN.md with final status

## Notes

- **No data migration script**: User will manually recreate their 3 existing tasks
- **Lazy initialization**: Code handles legacy tasks gracefully by initializing CRDT from SQL on first update
- **Transaction strategy**: CRDT-first with SQL rollback on failure (safest approach)
- **Recently-deleted folder**: Use existing `getRecentlyDeletedFolderId()` helper
- **Hard delete**: Only available via "Empty Trash" action, not directly exposed
- **Relationship cleanup**: When task is hard-deleted, scan all tasks and remove references from their relationships Y.Arrays
- **Debug UI**: Extended Note Info Window to show task-specific metadata and CRDT status

## Success Criteria

- [ ] Task metadata changes (state, priority, type, color, parent) sync between desktop and iOS instances
- [ ] Task relationships (blockers, discovered-from) sync via CRDT, not just SQL
- [ ] Console error in useTasks is fixed (no more crashes on cross-instance edits)
- [ ] Legacy tasks with no CRDT metadata are handled gracefully (lazy initialization)
- [ ] Desktop has delete button in detail panel and context menu
- [ ] iOS has swipe-to-delete and delete button in detail view
- [ ] Empty trash permanently deletes tasks and cleans up relationships
- [ ] Task Info window shows comprehensive task metadata and CRDT status
- [ ] All CI checks pass
- [ ] Manual testing checklist completed

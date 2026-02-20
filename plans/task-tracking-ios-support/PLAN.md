# iOS Task Tracking Support - Implementation Plan

**Overall Progress:** `90%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

---

## Overview

This plan implements full iOS support for the task tracking system to achieve feature parity with desktop. The implementation follows an incremental approach, building on the existing read-only iOS infrastructure.

### Current State

- ✅ Complete Swift models (Task, Project)
- ✅ CRDT read operations (loadTaskInfo, loadProjectsInfo)
- ✅ Database caching with sync
- ✅ Read-only views (TaskListView, TaskDetailView, ProjectListView)

### Target State

- ✅ Task creation and editing
- ✅ Relationship management (parent, blockers)
- ✅ Project creation and configuration
- ✅ Kanban board with drag-and-drop
- ✅ Bidirectional sync (iOS ↔ Desktop)
- ✅ Full feature parity with desktop

---

## Phase 7A: Task Editing Foundation (Essential)

**Progress:** `100%` ✅ COMPLETE
**Goal:** Enable creating and editing tasks from iOS

### 7A.0: JavaScript Bridge Task Operations ✅ COMPLETED

**CRITICAL**: Tasks are notes with `isTask: true`, but we need bridge helper methods for task-specific operations.

File: `packages/shared/src/ios-bridge/task-operations.ts`

- [x] 🟩 **Create `extractTaskInfo()` method**
  - Extract full TaskInfo from note CRDT
  - Include: projectId, stateId, typeId, priority, color, parentTaskId ✅
  - Include computed: slug, childCount, blockerCount, discoveredFromCount ✅
  - Return TaskInfo type (already defined in types.ts) ✅

- [x] 🟩 **Create `updateTaskState()` method**
  - Update stateId in note metadata ✅
  - Return {updateBase64} for iOS to persist ✅
  - Use transact() for atomic update ✅

- [x] 🟩 **Create `updateTaskPriority()` method**
  - Update priority in note metadata (1-5) ✅
  - Return {updateBase64} ✅
  - Validate priority 1-5 ✅

- [x] 🟩 **Create `updateTaskType()` method**
  - Update typeId in note metadata ✅
  - Handle null (no type) ✅
  - Return {updateBase64} ✅

- [x] 🟩 **Create `updateTaskColor()` method**
  - Update color in note metadata ✅
  - Handle null (no color) ✅
  - Return {updateBase64} ✅

- [x] 🟩 **Create `setTaskParent()` method**
  - Update parentTaskId in note metadata ✅
  - Handle null (remove parent) ✅
  - Return {updateBase64} ✅

- [x] 🟩 **Create `addBlockingTask()` method**
  - Add to relationships.blockers Y.Array ✅
  - Check for duplicates ✅
  - Return {updateBase64} ✅

- [x] 🟩 **Create `removeBlockingTask()` method**
  - Remove from relationships.blockers Y.Array ✅
  - Return {updateBase64} ✅

- [x] 🟩 **Create `addDiscoveredFromTask()` method**
  - Add to relationships.discoveredFrom Y.Array ✅
  - Check for duplicates ✅
  - Return {updateBase64} ✅

- [x] 🟩 **Export from `ios-bridge/index.ts`**
  - Add task operations to bridge object ✅
  - Export for Swift to call ✅

- [x] 🟩 **Write unit tests for task bridge operations**
  - Test each operation independently ✅
  - Test updateBase64 is valid Yjs update ✅
  - Test metadata changes apply correctly ✅
  - Test relationship array operations ✅
  - All 20 tests pass ✅

**Note**: Can reuse existing bridge methods:

- ✅ `createNote()` - Works for tasks (set `isTask: true` in params)
- ✅ Comment operations - Already work for tasks (same document)

### 7A.1: iOS CRDT Write Operations (COMPLETE ✅)

File: `packages/ios/NoteCove/CRDT/CRDTManager+Tasks.swift`

- [x] 🟩 **Base infrastructure (pre-existing)**
  - `createNewTask()` - Creates task directory structure ✅
  - `saveTaskUpdate()` - Saves CRDT updates to log files ✅
  - `saveTaskSnapshot()` - Saves state to database cache ✅
  - `listTaskIds()` - Scans sharded task directories ✅
  - `loadTaskInfo()` - Loads and extracts task metadata ✅

- [x] 🟩 **Task update operations (newly added)**
  - `updateTaskState(taskId:stateId:)` - Changes task state ✅
  - `updateTaskPriority(taskId:priority:)` - Changes priority (1-5) ✅
  - `updateTaskType(taskId:typeId:)` - Changes task type ✅
  - `updateTaskColor(taskId:color:)` - Changes visual color ✅
  - `setTaskParent(taskId:parentTaskId:)` - Sets parent for subtasks ✅
  - `addBlockingTask(taskId:blockerTaskId:)` - Adds blocker relationship ✅
  - `removeBlockingTask(taskId:blockerTaskId:)` - Removes blocker ✅
  - `addDiscoveredFromTask(taskId:sourceTaskId:)` - Adds discovery link ✅

**Pattern Used:**

1. Load task if not already open
2. Call JavaScript bridge method
3. Get base64 update from bridge
4. Get sequence number from ActivityLogger
5. Call `saveTaskUpdate()` to write log file
6. Record activity with matching sequence
7. Close task if we loaded it

All methods follow the same pattern as `CRDTManager+Notes.swift` write operations.

### 7A.2: Task Creation UI (COMPLETE ✅)

Files: `packages/ios/NoteCove/Views/TaskListView.swift`, `CreateTaskView.swift`

**Bridge Enhancement:**

- [x] 🟩 **Add `updateTaskTitle()` bridge method**
  - Added to task-operations.ts ✅
  - Exported from ios-bridge/index.ts ✅
  - Implemented updateTaskTitle() in CRDTManager+Tasks.swift ✅
  - Added unit tests (2 tests pass) ✅

**Task Creation UI:**

- [x] 🟩 **Add "+" button in toolbar**
  - Added to TaskListView.swift navigation bar ✅
  - Also added "Create Task" button in empty state ✅

- [x] 🟩 **Add CreateTaskView (detailed modal form)**
  - Full form with all task metadata fields ✅
  - Title TextField (required) ✅
  - Priority Picker (default: P3) ✅
  - Type Picker (optional, shows project types) ✅
  - Color Picker (optional, 9 colors) ✅
  - Parent Task Picker (optional, shows all tasks) ✅
  - Folder selector (optional) ✅
  - Calls createNewTask() → updateTaskTitle() → other updates ✅
  - Sets initial state to first non-terminal state ✅
  - Dismisses on success, shows error on failure ✅

**Implementation Details:**

- Task creation flow:
  1. Create empty task with createNewTask(folderId, projectId)
  2. Load task state
  3. Update title (new method!)
  4. Update priority (if not default P3)
  5. Update type (if selected)
  6. Update color (if selected)
  7. Set parent (if selected)
  8. Set initial state
  9. Close task and trigger sync
- TaskListView updates automatically via database observation
- Sheet presentation triggered by showingCreateTask state variable

**UI Tests** (completed - formerly deferred to Phase 7F):

- [x] 🟩 Test CreateTaskView form validation (testTaskCreationValidation)
- [x] 🟩 Test creating task with all metadata (testTaskCreationFlow)
- [x] 🟩 Test task appears in list after creation (testTaskCreationFlow)

### 7A.3: Task Editing UI ✅ COMPLETED

File: `packages/ios/NoteCove/Views/TaskDetailView.swift`

- [x] 🟩 **Make state picker functional**
  - Remove read-only constraint ✅
  - On change: call `updateTaskState()` via bridge ✅
  - Generate update Base64 ✅
  - Call `saveTaskUpdate()` ✅
  - Optimistic UI update with error handling ✅
  - Added updateTaskState() method ✅

- [x] 🟩 **Make priority picker functional**
  - On change: call `updateTaskPriority()` via bridge ✅
  - Generate update Base64 ✅
  - Call `saveTaskUpdate()` ✅
  - Optimistic UI update with error handling ✅
  - Added updateTaskPriority() method ✅

- [x] 🟩 **Make type picker functional**
  - On change: call `updateTaskType()` via bridge ✅
  - Handle null (no type) ✅
  - Generate update Base64 ✅
  - Call `saveTaskUpdate()` ✅
  - Added updateTaskType() method ✅

- [x] 🟩 **Make color picker functional**
  - On change: call `updateTaskColor()` via bridge ✅
  - Update color bar in UI ✅
  - Generate update Base64 ✅
  - Call `saveTaskUpdate()` ✅
  - Added updateTaskColor() method ✅

- [x] 🟩 **Added TaskColor enum to Task.swift**
  - Moved from CreateTaskView for code reuse ✅
  - 9 standard colors with SwiftUI Color mapping ✅
  - Used by both CreateTaskView and TaskDetailView ✅

**Implementation Details:**

- Added @State variables for editable fields (editableStateId, editablePriority, editableTypeId, editableColor)
- Created custom init to initialize state from task
- Each picker has onChange handler calling CRDT update method
- Error handling with user-visible error messages
- Loading states (isUpdating) disable pickers during updates
- Automatic revert if update fails
- Database refresh trigger on success
- State picker shows colored dots for visual state indication
- Type picker shows icons if available
- Color picker shows color preview circles

**Deferred Items** (not needed for core editing):

- [ ] 🟨 **Add edit mode toggle** (deferred - pickers are immediately editable)
  - Not required - inline editing is more natural for metadata
  - Edit mode toggle better suited for rich text content editing

- [ ] 🟨 **Add auto-save on view disappear** (deferred - not needed)
  - Changes save immediately via onChange handlers
  - No pending state to flush

**UI Tests** (completed - formerly deferred to Phase 7F):

- [x] 🟩 Test changing task state (testChangeTaskState)
- [x] 🟩 Test changing priority (testChangeTaskPriority)
- [x] 🟩 Test changing type (testChangeTaskType)
- [x] 🟩 Test changing color (testChangeTaskColor)
- [x] 🟩 Verify changes sync to desktop (ios-desktop-task-sync E2E tests)

### 7A.4: Activity Logging Integration ✅ COMPLETED

File: `packages/ios/NoteCove/Storage/ActivityLogger.swift`

- [x] 🟩 **Add task activity support**
  - Verified `ActivityItemType.task` exists (line 20) ✅
  - Added convenience method `recordTaskActivity(taskId:sequenceNumber:)` ✅
  - Added convenience method `getNextSequenceNumber(forTask:)` ✅
  - Ensured format: `task|taskId|sequenceNumber` ✅
  - Added tests for mixed note/task activities ✅

- [x] 🟩 **Verified sequence tracking**
  - Confirmed sequence numbers are per-item using key "\(itemType):\(itemId)" ✅
  - Sequence generation tested in ActivityLoggerTests ✅
  - Sequences match CRDT log files (both use same ActivityLogger.getNextSequenceNumber()) ✅

**Implementation Details:**

- Activity logging already integrated in CRDTManager+Tasks.swift:
  - createNewTask() records activity with sequence 1 (line 499)
  - saveTaskUpdate() gets next sequence (line 534) and records activity (line 560)
- Convenience methods match note API pattern for consistency
- Tests added: testTaskActivityConvenienceMethods(), testMixedNoteAndTaskActivities()
- All 22 task operations bridge tests pass

**Integration Points:**

- CRDTManager+Tasks.swift calls ActivityLogger.shared.recordActivity(itemType: .task, ...)
- Sequence numbers synchronized between CRDT log files and activity log
- Per-item sequences ensure tasks and notes tracked independently
- Format: task|{taskId}|{sequenceNumber}

### 7A.5: Testing and Verification ✅ COMPLETED

**Status:** ✅ Automated E2E tests added and passing - comprehensive test coverage

**Fixed Issues:**

- ✅ zstd module dependency added (v1.0.1)
- ✅ CreateTaskView.swift added to Xcode project
- ✅ DatabaseManager composite keys for project states/types
- ✅ All 3 projects now show in project list
- ✅ Task list refreshes when switching projects (onChange handler)
- ✅ JavaScript exception handling in updateTaskTitle
- ✅ Fixed loadTaskInfo to call extractTaskInfo (not extractTaskMetadata)
- ✅ Type picker displays text correctly (Label vs HStack fix)
- ✅ CreateTaskView uses correct DatabaseManager methods

**Known Limitations (out of scope for Phase 7A):**

- ⚠️ Task detail view missing body/content display (Phase 7E)
- ⚠️ Task detail view missing parent task display (Phase 7B.2)
- ⚠️ Task detail view missing blocker tasks display (Phase 7B.3)
- ⚠️ Task detail view missing discovered-from display (Phase 7B.3)
- ⚠️ Task detail view missing comments display (Phase 7E)

**E2E Test Coverage** (XCUITest in TaskTrackingUITests.swift):

- ✅ **testAllProjectsDisplay()**
  - Regression test for composite primary key fix
  - Verifies all projects display (not just 1 of 3)
  - Ensures projects with same state IDs can coexist

- ✅ **testProjectSwitchingRefreshesTaskList()**
  - Regression test for onChange(of: project.id) handler
  - Verifies task list updates when navigating between projects
  - Tests that SwiftUI view refresh works correctly
  - Compares task lists across multiple projects

- ✅ **testTaskTitlesDisplayCorrectly()**
  - Regression test for extractTaskInfo vs extractTaskMetadata
  - Verifies task titles (not body text) show in list
  - Navigates to detail view to verify consistency

- ✅ **testTaskCreationFlow()**
  - End-to-end test for CreateTaskView
  - Tests title input, priority picker, type picker, color picker
  - Verifies task appears in list after creation
  - Uses unique title with timestamp to identify created task

- ✅ **testTaskCreationValidation()**
  - Tests Create button enable/disable logic
  - Verifies button is disabled when title is empty
  - Verifies button enables when title is entered

**Test Infrastructure**:

- ✅ **Test data framework created**
  - TestDataSetup.swift creates empty test storage directory
  - NoteCoveApp detects --create-test-data argument
  - Skips onboarding and legal acceptance for test runs
  - TaskTrackingUITests use launchAppWithTestData() helper

- ⚠️ **Test Data Limitation**:
  - iOS cannot create projects (desktop-only operation)
  - Tests run and skip gracefully when no data exists
  - To run with real data, need one of:
    - Physical device/simulator with synced iCloud data from desktop
    - Pre-made test fixtures with CRDT files (projects/tasks)
    - Manual creation of test data on desktop, then sync to test storage

**Manual Testing Checklist** (Optional - E2E tests cover core functionality when data exists):

- [ ] 🟨 **Test iOS → Desktop sync**
  - Create task on iOS simulator/device
  - Verify task appears on desktop
  - Edit task metadata on iOS (title, state, priority, type, color)
  - Verify changes sync to desktop
  - Verify activity log entries created
  - Update PLAN.md

- [ ] 🟨 **Test Desktop → iOS sync**
  - Create task on desktop
  - Verify task appears on iOS
  - Edit task metadata on desktop
  - Verify changes sync to iOS
  - Verify database cache updated
  - Update PLAN.md

- [ ] 🟨 **Test conflict scenarios**
  - Edit same task on both platforms offline
  - Bring both online
  - Verify CRDT merges correctly (Last-Write-Wins for metadata)
  - Verify no data loss
  - Verify UI updates after merge
  - Update PLAN.md

**Test Scenarios:**

1. **Task Creation**
   - iOS: Create task with all metadata filled
   - Desktop: Verify all fields correct (title, priority, state, type, color, parent)

2. **State Changes**
   - iOS: Move task through workflow (To Do → In Progress → Done)
   - Desktop: Verify state transitions appear

3. **Metadata Updates**
   - iOS: Change priority, type, color
   - Desktop: Verify metadata changes

4. **Activity Logging**
   - iOS: Check activity log file contains task entries
   - Desktop: Verify sync reads task activity entries
   - Format: task|{taskId}|{sequenceNumber}

---

## Phase 7B: Relationship Management (Important)

**Progress:** `100%` ✅ COMPLETE
**Goal:** Enable managing task relationships from iOS

### 7B.1: CRDT Relationship Operations ✅ COMPLETE

File: `packages/ios/NoteCove/CRDT/CRDTManager+Tasks.swift`

- [x] 🟩 **Add `setTaskParent()` method**
  - Call JavaScript bridge `setTaskParent(taskId, parentTaskId?)` ✅
  - Handle null (remove parent) ✅
  - Generate update Base64 ✅
  - Call `saveTaskUpdate()` ✅

- [x] 🟩 **Add `addBlockingTask()` method**
  - Call JavaScript bridge `addBlockingTask(taskId, blockerTaskId)` ✅
  - Generate update Base64 ✅
  - Call `saveTaskUpdate()` ✅

- [x] 🟩 **Add `removeBlockingTask()` method**
  - Call JavaScript bridge `removeBlockingTask(taskId, blockerTaskId)` ✅
  - Generate update Base64 ✅
  - Call `saveTaskUpdate()` ✅

- [x] 🟩 **Add `addDiscoveredFromTask()` method**
  - Call JavaScript bridge `addDiscoveredFromTask(taskId, sourceTaskId)` ✅
  - Generate update Base64 ✅
  - Call `saveTaskUpdate()` ✅

- [x] 🟩 **Add `removeDiscoveredFromTask()` method** (added 2024-02-14)
  - Call JavaScript bridge `removeDiscoveredFromTask(taskId, sourceTaskId)` ✅
  - Generate update Base64 ✅
  - Call `saveTaskUpdate()` ✅

- [x] 🟩 **Add `getTaskRelationships()` method** (added 2024-02-14)
  - Call JavaScript bridge `getTaskRelationships(taskId)` ✅
  - Returns (blockerIds, discoveredFromIds) ✅
  - Used by TaskDetailView to load relationships from CRDT ✅

- [x] 🟩 **Write unit tests for relationships**
  - Tests included in task-operations.test.ts ✅
  - All 29 bridge tests pass ✅

### 7B.2: Relationship UI ✅ COMPLETE

File: `packages/ios/NoteCove/Views/TaskDetailView.swift`

- [x] 🟩 **Add parent task picker**
  - "Set parent task..." button when no parent ✅
  - Remove button (x) when parent exists ✅
  - Modal TaskPickerView with parent selection mode ✅
  - Filter out self and descendants ✅
  - Call `setTaskParent()` on selection ✅

- [x] 🟩 **Add blocker management**
  - "+" button to add blockers ✅
  - Modal TaskPickerView with blocker selection mode ✅
  - Filter out self ✅
  - Call `addBlockingTask()` on selection ✅
  - Remove button (x) on each blocker row ✅
  - Call `removeBlockingTask()` on removal ✅

- [x] 🟩 **Add discovered-from management**
  - "+" button to add discovered-from tasks ✅
  - Modal TaskPickerView with discovered-from mode ✅
  - Call `addDiscoveredFromTask()` on selection ✅
  - Remove button (x) on each source row ✅
  - Call `removeDiscoveredFromTask()` on removal ✅

- [x] 🟩 **Create TaskPickerView component**
  - File: `packages/ios/NoteCove/Views/TaskPickerView.swift` ✅
  - Searchable list of tasks with search bar ✅
  - Group by project with section headers ✅
  - Show task state (color dot), slug, title, priority ✅
  - Filter by project with segmented control ✅
  - TaskPickerMode enum for different filtering behaviors ✅
  - Support for parent/blocker/discovered-from modes ✅

**UI Tests** (completed - formerly deferred to Phase 7F):

- [x] 🟩 Test setting parent task (testSetParentTask)
- [x] 🟩 Test adding blocker (testAddBlocker)
- [x] 🟩 Test removing blocker (testRemoveBlocker)
- [x] 🟩 Test discovered-from relationship (testDiscoveredFromRelationship)

### 7B.3: Relationship Display Enhancements ✅ COMPLETE

- [x] 🟩 **Child tasks display**
  - Shows in TaskDetailView relationships section ✅
  - Tap to navigate to child ✅
  - State color indicator on each child ✅

- [x] 🟩 **Blocker display**
  - Shows in TaskDetailView relationships section ✅
  - State color indicator on each blocker ✅
  - Tap to navigate to blocker ✅
  - Remove button on each blocker ✅

- [x] 🟩 **Relationship badges in TaskRowView**
  - Parent/subtask indicator (purple "Subtask" badge) ✅
  - Child count badge with arrow.down.right icon ✅
  - Blocker count badge (orange) with exclamationmark.triangle icon ✅
  - Discovered-from count badge (blue) with link icon ✅

---

## Phase 7C: Project Management (Important)

**Progress:** `100%` ✅ COMPLETE
**Goal:** Enable creating and configuring projects from iOS

### 7C.1: CRDT Project Operations ✅ COMPLETE

File: `packages/ios/NoteCove/CRDT/CRDTManager+Projects.swift`

- [x] 🟩 **Add `createProject()` method**
  - Call JavaScript bridge `createProject(params)` ✅
  - Validate slug prefix ✅
  - Get {projectId, updateBase64} ✅
  - Write update to projects log file ✅
  - Record activity log entry ✅
  - **Verified working with E2E tests** ✅

- [x] 🟩 **Add `saveProjectUpdate()` method**
  - Similar to `saveTaskUpdate()` but for projects singleton ✅
  - Path: `projects/projects.{sdId}.log` ✅
  - Get sequence number ✅
  - Record activity ✅

- [x] 🟩 **Add `updateProject()` method**
  - Call JavaScript bridge `updateProject(projectId, updates)` ✅
  - Support: name, slugPrefix, defaultFolderId ✅
  - Generate update Base64 ✅
  - Call `saveProjectUpdate()` ✅

- [x] 🟩 **Add state management methods**
  - `addProjectState(sdId, projectId, stateId, name, color, isTerminal, order)` ✅
  - `updateProjectState(sdId, projectId, stateId, name?, color?, isTerminal?, order?)` ✅
  - `removeProjectState(sdId, projectId, stateId)` ✅
  - All call appropriate JavaScript bridge methods ✅

- [x] 🟩 **Add type management methods**
  - `addProjectType(sdId, projectId, typeId, name, icon, order)` ✅
  - `updateProjectType(sdId, projectId, typeId, name?, icon?, order?)` ✅
  - `removeProjectType(sdId, projectId, typeId)` ✅
  - All call appropriate JavaScript bridge methods ✅

- [x] 🟩 **Add `archiveProject()` / `restoreProject()` methods**
  - `archiveProject(sdId, projectId)` sets deleted=true ✅
  - `restoreProject(sdId, projectId)` sets deleted=false ✅
  - Both call appropriate JavaScript bridge methods ✅

**Infrastructure Fixes (2024-02-14):**

- [x] 🟩 **Fixed JavaScript bundle auto-copy**
  - `packages/shared/scripts/build-ios-bridge.mjs` now copies bundle to iOS project ✅
  - `packages/ios/ci-local.sh` rebuilds bundle before tests ✅
  - Prevents stale bundle issues ✅

- [x] 🟩 **Fixed E2E test accessibility**
  - `testAllProjectsDisplay` now extracts names from static texts ✅
  - Added accessibility labels to ProjectListView ✅

**Unit Tests** (completed - formerly deferred to Phase 7F):

- [x] 🟩 Test createProject with validation (ProjectCRDTTests - 5 tests)
- [x] 🟩 Test updateProject (testUpdateProject_ChangesName)
- [x] 🟩 Test state configuration (testAddProjectState, testUpdateProjectState, testRemoveProjectState)
- [x] 🟩 Test type configuration (testAddProjectType, testUpdateProjectType, testRemoveProjectType)
- [x] 🟩 Test archive/restore (testArchiveProject, testRestoreProject)

**Bug fix discovered during testing:**

- Fixed `updateProject()` in project-operations.ts: `null` parameters from Swift JSContext
  were overwriting existing values. Changed `!== undefined` to `!= null` for `name` and
  `slugPrefix` checks to properly skip null parameters.

### 7C.2: Project Creation UI ✅ COMPLETE

File: `packages/ios/NoteCove/Views/CreateProjectView.swift`

- [x] 🟩 **Create project creation form**
  - Modal NavigationStack ✅
  - Project name TextField ✅
  - Slug prefix TextField (validated, auto-uppercase) ✅
  - Default states with color indicators ✅
  - Default types with icons ✅
  - Add/delete states and types ✅
  - Create button (disabled until valid) ✅
  - Cancel button ✅
  - Loading indicator during creation ✅

- [x] 🟩 **Add slug prefix validation**
  - Real-time validation feedback ✅
  - Rules: alphanumeric+underscore, max 10 chars ✅
  - Auto-uppercase to match convention ✅
  - Preview of task numbering format ✅

- [x] 🟩 **Update ProjectListView**
  - Add "+" button in toolbar ✅
  - "Create Project" button in empty state ✅
  - Show CreateProjectView sheet ✅
  - List reloads via database observation ✅

- [x] 🟩 **Write UI tests for project creation** (completed - formerly deferred)
  - Test creating project with valid slug (testCreateProjectWithValidSlug) ✅
  - Test validation errors (testProjectCreationValidation) ✅
  - Test slug validation error (testProjectSlugValidationError) ✅
  - Verify project appears in list ✅

### 7C.3: Project Configuration UI ✅ COMPLETE

File: `packages/ios/NoteCove/Views/ProjectDetailView.swift`

- [x] 🟩 **Create project detail/settings view**
  - Navigate from ProjectListView via swipe action ✅
  - Show project info (name, slug, task count) ✅
  - Edit name button with inline editing ✅
  - States section with Edit button ✅
  - Types section with Edit button ✅
  - Archive button with confirmation ✅

- [x] 🟩 **Create StateEditorView**
  - Modal sheet for editing states ✅
  - List of existing states with drag reorder ✅
  - Add state button ✅
  - Edit state: name, color picker, isTerminal toggle, order ✅
  - Delete state (mark for deletion) ✅
  - Reorder states via drag handles ✅
  - Save button calls individual CRDT methods ✅

- [x] 🟩 **Create TypeEditorView**
  - Modal sheet for editing types ✅
  - List of existing types with drag reorder ✅
  - Add type button ✅
  - Edit type: name, icon picker, order ✅
  - Delete type (mark for deletion) ✅
  - Reorder types via drag handles ✅
  - Save button calls individual CRDT methods ✅

**UI Tests** (completed - formerly deferred to Phase 7F):

- [x] 🟩 **Write UI tests for project configuration**
  - Test editing project name (testEditProjectName) ✅
  - Test editing states (testEditProjectStates) ✅
  - Test editing types (testEditProjectTypes) ✅
  - Test archive (testArchiveProject) ✅
  - Changes sync verified via ios-desktop-project-sync E2E tests ✅

---

## Phase 7D: Kanban View ✅ COMPLETE

**Progress:** `100%` 🟩 DONE
**Goal:** Full Kanban board with drag-and-drop
**Detailed plan:** [kanban-ios/PLAN.md](./kanban-ios/PLAN.md)

### 7D.1-3: Models, Bridge, Swift Methods ✅

- [x] 🟩 `boardType` in bridge types/Swift models, board parsing in CRDTManager
- [x] 🟩 DB schema migration v13 — project_boards, project_board_columns, task_board_positions
- [x] 🟩 JS bridge methods (7 board CRUD + 3 position ops), 24 tests
- [x] 🟩 Swift CRDTManager methods for board/column/position operations, 22 tests

### 7D.4: Navigation + Core Views ✅

- [x] 🟩 List/Board segmented picker, KanbanTaskCard, KanbanColumnView, KanbanBoardView
- [x] 🟩 E2E test: iOS Kanban DnD state change replicates to desktop

### 7D.5: Drag-and-Drop ✅

- [x] 🟩 `.draggable()` + `.dropDestination()`, optimistic local state update
- [x] 🟩 Same-column prevention, `withAnimation(.spring(duration: 0.3))`
- [x] 🟩 Context menu "Move to..." submenu on long-press
- [x] 🟩 XCUITests for view switcher, board columns, context menu (4 tests)

### 7D.6: Board Auto-Creation ✅

- [x] 🟩 Auto-creates "Main Board" in CRDT on first Kanban view (matches desktop behavior)

### 7D.7: Custom Board Support ✅

- [x] 🟩 `KanbanFilter.swift` — filter matching (AND/OR logic), specificity scoring, JSON parsing (23 unit tests)
- [x] 🟩 Custom board task grouping: explicit positions first, filter matching fallback
- [x] 🟩 Cross-column drag-drop for custom boards (position-based)
- [x] 🟩 Within-column reordering deferred (SwiftUI `.dropDestination` limitation)

### 7D.8: Board Configuration UI ✅

- [x] 🟩 `BoardEditorView` — edit name, type, columns (add/edit/delete/reorder), delete board
- [x] 🟩 `ColumnEditorView` — name, color picker, state-based state picker, custom filter editor
- [x] 🟩 Board header bar with board selector (multi-board) + gear icon → editor sheet

### 7D.9: Live Updates + Documentation ✅

- [x] 🟩 GRDB `ValueObservation` for live task updates confirmed
- [x] 🟩 Website docs updated — replaced "Coming Soon" with full iOS feature list

### Bug Fixes Applied

- [x] 🟩 Segmented picker visibility, wrong tasks per project, drop UI, FTS constraint, verbose logging

### Future / Follow-Up Items

- **Full-screen expansion** — expand list/board to full screen (user requested)
- **Desktop "Note not loaded" race condition** — pre-existing in CRDTManager.loadNote()

---

## Phase 7E: Attachments, Comments, and Polish (Final)

**Progress:** `100%` ✅ COMPLETE
**Goal:** Enable task attachments, comments, and polish the UI
**Detailed plan:** [attachments-comments-ios/PLAN.md](./attachments-comments-ios/PLAN.md)

### 7E.0: Critical Bug Fixes ✅

Five save-routing bugs where task CRDT updates were written to `{SD}/notes/` instead of `{SD}/tasks/`:

- [x] 🟩 TipTapWebView auto-save hardcoded `saveNoteUpdate` — added `itemType` parameter
- [x] 🟩 CRDTManager+Comments hardcoded `saveNoteUpdate` — added `itemType` to all 8 mutation methods
- [x] 🟩 `loadTaskInfo()` closed document before comments read — switched to `loadTaskStateForEditor()`
- [x] 🟩 `saveSnapshotAndUpdateMetadata` was note-specific — created `saveTaskSnapshotAndUpdateMetadata`
- [x] 🟩 `CommentPanelView.loadComments` called `loadNoteStateForEditor` — added `itemType` branching

### 7E.1: Task Rich Text Editor ✅

- [x] 🟩 Replaced plain-text contentSection with full TipTapWebView (`itemType: "task"`)
- [x] 🟩 Edit/Done toggle in toolbar, EditorFormattingToolbar when editing
- [x] 🟩 Document lifecycle: `loadTaskStateForEditor` → edit → flush → `saveTaskSnapshotAndUpdateMetadata` → `closeNote` → `unregisterEditor`
- [x] 🟩 NoteEditorBridge integration for live sync updates

### 7E.2: Photo Attachments ✅

- [x] 🟩 PhotosPicker integration with `handleSelectedPhoto`
- [x] 🟩 Saves via MediaStorage with `itemType: "task"`, image ID format `tasks_{taskId}_{attachmentId}`
- [x] 🟩 Inserts into TipTap editor via `NoteCoveEditor.insertNotecoveImage`

### 7E.3: Comments ✅

- [x] 🟩 Inline "Add Comment" TextField + send button in Discussion section
- [x] 🟩 `submitNewComment()` creates standalone thread via `CommentThreadInput` with empty anchors
- [x] 🟩 Comment count display with "View All" button → CommentPanelView sheet (full CRUD: add, reply, delete, resolve)
- [x] 🟩 CommentPanelView receives `itemType: "task"` for correct load/save routing

### 7E.4: Desktop E2E Sync Test ✅

- [x] 🟩 `task-comments-sync.spec.ts` — iOS→Desktop comment sync verification (2 tests)
- [x] 🟩 New `ios-simulator.ts` helpers: `addCommentToTaskDoc()`, `simulateIOSCreateTaskWithComment()`

### 7E.5: CI Improvement ✅

- [x] 🟩 Added iOS `xcodebuild build` to CI pipeline (CLAUDE.md, ci-local-fast.js, ci-local.js)

### 7E.6: Website Documentation ✅

- [x] 🟩 Updated `website/features/tasks-projects.md` iOS Support section — Rich Text Editor, Photo Attachments, Comments & Discussion

### UI Polish (Deferred)

User approved skipping broad polish items — animations, performance optimization, full accessibility audit are separate efforts.

---

## Phase 7F: Testing and Documentation (Required)

**Progress:** `75%`
**Goal:** Comprehensive testing and documentation

### 7F.1: E2E Testing ✅ COMPLETE

Completed via ios-sync-audit branch (merged to main).

Files:

- `packages/desktop/e2e/ios-desktop-task-sync.spec.ts` - Task sync E2E tests
- `packages/desktop/e2e/ios-desktop-folder-sync.spec.ts` - Folder sync E2E tests
- `packages/desktop/e2e/ios-desktop-project-sync.spec.ts` - Project sync E2E tests
- `packages/desktop/e2e/ios-desktop-note-sync.spec.ts` - Note sync E2E tests
- `packages/desktop/e2e/utils/ios-simulator.ts` - iOS simulator bridge for Playwright

- [x] 🟩 **Create Playwright E2E tests** (20 tests, all passing)
  - Bidirectional sync for tasks, notes, folders, projects ✅
  - iOS→Desktop and Desktop→iOS sync verified ✅
  - Activity log format verified ✅
  - Cross-platform log format round-trip tests ✅

### 7F.1b: Deferred UI/Unit Tests ✅ COMPLETE

Previously deferred tests from Phases 7A, 7B, 7C now implemented:

**XCUITests** (in TaskTrackingUITests.swift):

- [x] 🟩 Task editing: state, priority, type, color changes (4 tests)
- [x] 🟩 Relationships: parent, blocker add/remove, discovered-from (4 tests)
- [x] 🟩 Project creation: valid slug, validation, slug error (3 tests)
- [x] 🟩 Project configuration: edit name, states, types, archive (4 tests)

**Unit Tests** (in ProjectCRDTTests.swift):

- [x] 🟩 Project CRDT operations: create, update, state/type config, archive/restore (14 tests)

**Accessibility identifiers added** for XCUITest targeting:

- TaskDetailView: StatePicker, PriorityPicker, TypePicker, ColorPicker, relationship buttons
- CreateProjectView: ProjectNameField, SlugPrefixField
- ProjectDetailView: EditStatesButton, EditTypesButton

### 7F.2: Manual Testing Checklist

- [ ] 🟥 **Visual layout testing**
  - Test on iPhone SE (smallest)
  - Test on iPhone 16 Pro Max (largest)
  - Test on iPad
  - Test landscape orientation
  - Update PLAN.md

- [ ] 🟥 **Accessibility testing**
  - VoiceOver navigation
  - Dynamic Type at largest size
  - High contrast mode
  - Update PLAN.md

- [ ] 🟥 **Performance testing**
  - Create 1000+ tasks
  - Test scrolling performance
  - Test sync performance
  - Test Kanban with many tasks
  - Update PLAN.md

### 7F.3: Website Documentation ✅ COMPLETE

**Note**: Plan originally referenced `website/features/task-tracking.md` and `website/platforms/ios.md` — neither existed. All task docs live in `website/features/tasks-projects.md`. No platforms directory or changelog exists.

- [x] 🟩 **Update task tracking feature page** (`website/features/tasks-projects.md`)
  - iOS Support section added in Phase 7E with full feature list ✅
  - Covers: List view, Kanban, task detail, rich text editor, photo attachments, comments, board config, live updates, cross-platform sync ✅

- [x] 🟩 **Add Tasks & Projects to sidebar navigation**
  - `tasks-projects.md` was missing from VitePress sidebar config ✅
  - Also added Import & Export, CLI, Developer Tools (all existing pages missing from nav) ✅

- [x] 🟩 **Fix stale "Coming Soon" section**
  - Features index said "iOS app with SwiftUI (coming soon)" — contradicted by Cross-Platform section ✅
  - Removed iOS from Coming Soon, kept Android as planned ✅

- [x] 🟩 **Website build verified** ✅

---

## Deferred Items

(Items moved here only with user approval)

- None currently

---

## Design Document Compliance

### Checked Documents:

- ✅ `ADR/storage/format-design.md` - Verified CRDT update patterns, sharding, activity logging
- ✅ `ADR/storage/supplemental.md` - Verified iOS-specific patterns
- ✅ Existing `CRDTManager+Notes.swift` - Pattern to follow for tasks

### Compliance Verification:

- ✅ Directory sharding: `tasks/{first}/{second}/{taskId}/` (single chars)
- ✅ Log file format: `{profileId}.{instanceId}.{timestamp}.crdtlog`
- ✅ Activity log format: `task|taskId|sequenceNumber`
- ✅ Sequence numbers match between CRDT logs and activity logs
- ✅ Snapshot + log architecture maintained
- ✅ Follow same patterns as notes for consistency

---

## File Summary

### New Shared Files:

- `packages/shared/src/ios-bridge/task-operations.ts` - Task bridge operations

### Modified Shared Files:

- `packages/shared/src/ios-bridge/index.ts` - Export task operations

### Modified iOS Files:

- `packages/ios/NoteCove/CRDT/CRDTManager+Tasks.swift` - Add write operations
- `packages/ios/NoteCove/CRDT/CRDTManager+Projects.swift` - Add write operations
- `packages/ios/NoteCove/CRDT/CRDTManager+Comments.swift` - Add itemType parameter for task/note routing
- `packages/ios/NoteCove/CRDT/CRDTManager+Snapshots.swift` - Add saveTaskSnapshotAndUpdateMetadata
- `packages/ios/NoteCove/Views/TaskListView.swift` - Add creation UI
- `packages/ios/NoteCove/Views/TaskDetailView.swift` - TipTap editor, photo attachments, comments
- `packages/ios/NoteCove/Views/TipTapWebView.swift` - Add itemType parameter for save routing
- `packages/ios/NoteCove/Views/CommentPanelView.swift` - Add itemType parameter for task/note routing
- `packages/ios/NoteCove/Views/NoteEditorView.swift` - Explicit itemType: "note"
- `packages/ios/NoteCove/Storage/ActivityLogger.swift` - Add task support
- `packages/ios/NoteCove/Storage/SnapshotManager.swift` - Add itemType to snapshot directory routing

### New iOS Files:

- `packages/ios/NoteCove/Views/CreateTaskView.swift` - Task creation form
- `packages/ios/NoteCove/Views/TaskPickerView.swift` - Relationship picker
- `packages/ios/NoteCove/Views/CreateProjectView.swift` - Project creation
- `packages/ios/NoteCove/Views/ProjectDetailView.swift` - Project settings
- `packages/ios/NoteCove/Views/StateEditorView.swift` - State configuration
- `packages/ios/NoteCove/Views/TypeEditorView.swift` - Type configuration
- `packages/ios/NoteCove/Views/KanbanBoardView.swift` - Kanban board (state-based, GRDB observation)
- `packages/ios/NoteCove/Views/KanbanColumnView.swift` - Single column with drop target
- `packages/ios/NoteCove/Views/KanbanTaskCard.swift` - Compact draggable task card
- `packages/ios/NoteCove/Views/BoardEditorView.swift` - Board configuration
- `packages/ios/NoteCove/Models/KanbanFilter.swift` - Filter matching

### Test Files:

- `packages/shared/src/ios-bridge/__tests__/task-operations.test.ts` - Bridge unit tests
- `packages/ios/NoteCoveTests/TaskCRDTTests.swift` - iOS unit tests
- `packages/ios/NoteCoveTests/ProjectCRDTTests.swift` - iOS unit tests
- `packages/ios/NoteCoveUITests/TaskEditingUITests.swift` - UI tests
- `packages/ios/NoteCoveUITests/ProjectManagementUITests.swift` - UI tests
- `packages/ios/NoteCoveUITests/KanbanUITests.swift` - UI tests
- `packages/desktop/e2e/ios-task-sync.spec.ts` - E2E tests
- `packages/desktop/e2e/task-comments-sync.spec.ts` - Task comment sync E2E tests

### Website Files:

- `website/features/task-tracking.md` - Update for iOS
- `website/platforms/ios.md` - Add task support

---

## Completion Checklist

- [x] All CRDT write operations implemented
- [x] Task creation and editing working
- [x] Relationship management working
- [x] Project management working
- [x] Kanban board with drag-and-drop working
- [x] Comments working (inline add + CommentPanelView for full CRUD)
- [x] Photo attachments working (PhotosPicker → MediaStorage → TipTap)
- [x] Rich text editor on tasks (TipTap with correct save routing)
- [x] All unit tests pass
- [x] All UI tests pass
- [x] All E2E tests pass
- [x] Bidirectional sync verified
- [x] Website documentation updated
- [ ] Manual testing complete
- [ ] Accessibility verified
- [ ] Performance acceptable
- [x] CI passes (format, lint, typecheck, test, iOS build)
- [ ] User approval received

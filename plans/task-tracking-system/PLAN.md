# Task Tracking System - Implementation Plan

**Overall Progress:** `60%` (Phases 1-6 complete, Phases 7/10/11 partial)

**Last Audited:** 2026-02-09 - See [Audit Report](../update-task-tracking-plan/AUDIT-REPORT.md)

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions & Decisions:**

- [QUESTIONS-1.md](./QUESTIONS-1.md) - Initial questions
- [QUESTIONS-2.md](./QUESTIONS-2.md) - Follow-ups
- [QUESTIONS-3.md](./QUESTIONS-3.md) - Scope clarification
- [QUESTIONS-4.md](./QUESTIONS-4.md) - Final confirmation & summary
- [PLAN-CRITIQUE.md](./PLAN-CRITIQUE.md) - Plan review and refinements

---

## Phase Overview

| Phase | Name                     | Status     | Description                                      |
| ----- | ------------------------ | ---------- | ------------------------------------------------ |
| 1     | Foundation               | 🟩 Done    | Data models, schema, slug system                 |
| 2     | Core Task System         | 🟩 Done    | Task CRUD, states, relationships, debug CLI      |
| 3     | Task Views (Desktop)     | 🟩 Done    | Task cards, detail view, comments, E2E tests     |
| 4     | Kanban (Desktop)         | 🟩 Done    | Kanban boards, columns, drag-drop, tests         |
| 4-bis | Project CRDT Persistence | 🟩 Done    | Store projects in SD for sync (fixed!)           |
| 5     | CLI Infrastructure       | 🟩 Done    | Instance registry, auth, IPC, init command       |
| 6     | CLI Task Commands        | 🟩 Done ⚠️ | Features complete, **tests missing**             |
| 7     | iOS Support              | 🟨 ~65%    | Models/views done, Kanban/project mgmt pending   |
| 8     | Virtual Folders          | 🟥 To Do   | Saved filter/sort views, E2E tests               |
| 9     | CLI Document Access      | 🟥 To Do   | Document/folder CLI commands                     |
| 10    | New Attachments          | 🟨 ~35%    | Infrastructure done, PDF/video pending           |
| 11    | Website Docs             | 🟨 ~50%    | Task/CLI docs done, feature list updates pending |
| 12    | Fix Flaky Tests          | 🟥 To Do   | Fix pre-existing test failures                   |

---

## Phase 1: Foundation

**Status:** 🟩 Done
**Detailed Plan:** [PLAN-PHASE-1.md](./PLAN-PHASE-1.md)

### Goals

- Define task and project data models
- Extend database schema for tasks and projects
- Implement JIRA-style slug parsing and formatting
- Set up project CRDT storage in SD

### Tasks

- [x] 🟩 **1.1: Task Data Model**
  - [x] 🟩 Extend NoteMetadata interface with task-specific fields (isTask discriminator)
  - [x] 🟩 Define TaskType as user-definable per-project (with defaults: bug, feature, chore)
  - [x] 🟩 Define TaskState as user-definable per-project with display colors
  - [x] 🟩 Default states for new projects: TODO, DOING, DONE (minimal, customizable)
  - [x] 🟩 Define task color palette constants (8-12 colors)
  - [x] 🟩 Write tests for task metadata validation
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.2: Project Data Model**
  - [x] 🟩 Define Project interface (id, name, slugPrefix, defaultFolderId, deleted, created, modified)
  - [x] 🟩 Define StateConfig interface (id, name, color, isTerminal)
  - [x] 🟩 Define TypeConfig interface (id, name, icon?)
  - [x] 🟩 Define KanbanBoardConfig interface (forward reference for Phase 4)
  - [x] 🟩 Create ProjectDoc CRDT class (like NoteDoc/FolderTreeDoc)
  - [x] 🟩 Define SD structure for projects: `{SD}/projects/{projectId}/`
  - [x] 🟩 Write tests for project CRDT operations
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.3: Slug System**
  - [x] 🟩 Find and reuse existing base64url UUID encoding (do NOT reimplement)
  - [x] 🟩 If multiple implementations exist, refactor to commonize
  - [x] 🟩 Implement slug formatting: `{slugPrefix}-{uniquePrefix}:{rest}`
  - [x] 🟩 Implement slug parsing (accept with or without `:rest` suffix)
  - [x] 🟩 Handle ambiguous slug resolution (return matching tasks with titles)
  - [x] 🟩 Note: Unique prefix calculated on-demand in Phase 2 (can change over time)
  - [x] 🟩 Write comprehensive slug parsing tests
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.4: Database Schema Updates**
  - [x] 🟩 Add `tasks` table (task-specific fields, references notes table)
  - [x] 🟩 Add `projects` table (id, name, slug_prefix, default_folder_id, sd_id, deleted)
  - [x] 🟩 Add `project_states` table (project_id, state_id, name, color, is_terminal, order)
  - [x] 🟩 Add `project_types` table (project_id, type_id, name, order)
  - [x] 🟩 Add `task_relationships` table (task_id, related_task_id, relationship_type)
  - [x] 🟩 Add `tasks_fts` FTS5 table for task search
  - [x] 🟩 Add indexes for slug lookups, project filtering
  - [x] 🟩 Create schema migration (v12)
  - [x] 🟩 Write migration tests
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **1.5: Project Storage**
  - [x] 🟩 Implement ProjectStorage class (load, save, sync)
  - [x] 🟩 Add project activity logging (deferred to integration phase)
  - [x] 🟩 Implement project sync across instances (deferred to integration phase)
  - [x] 🟩 Write integration tests
  - [x] 🟩 Update PLAN.md

---

## Phase 2: Core Task System

**Status:** 🟩 Done
**Detailed Plan:** [PLAN-PHASE-2.md](./PLAN-PHASE-2.md)

### Goals

- Implement task CRUD operations
- Handle task state transitions and auto-completion
- Implement task relationships (parent, blocks, discovered-from)
- Detect circular blocking relationships
- Create debug CLI for testing

### Tasks

- [x] 🟩 **2.1: Task Repository**
  - [x] 🟩 Create TaskRepository class (uses DatabaseAdapter)
  - [x] 🟩 Implement createTask with project validation
  - [x] 🟩 Implement updateTask (state, priority, type, color, etc.)
  - [x] 🟩 Implement deleteTask (soft delete)
  - [x] 🟩 Implement getTask, getTaskBySlug
  - [x] 🟩 Implement unique prefix calculation (min 3 chars, scoped to project, on-demand)
  - [x] 🟩 Implement listTasks with filters (project, state, folder, created, modified, etc.)
  - [x] 🟩 Write tests for all repository methods (51 tests)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **2.2: Task State Management**
  - [x] 🟩 Implement state transition (no rules for now, any state to any state)
  - [x] 🟩 Implement auto-completion: parent completes when all children reach terminal state
  - [x] 🟩 Implement cascading auto-completion (grandparents)
  - [x] 🟩 Write tests for auto-completion scenarios (12 tests)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **2.3: Task Relationships**
  - [x] 🟩 Implement setParentTask (single parent enforcement)
  - [x] 🟩 Implement addBlockingTask / removeBlockingTask
  - [x] 🟩 Implement addDiscoveredFrom / removeDiscoveredFrom
  - [x] 🟩 Implement getChildTasks, getBlockingTasks, getBlockedByTasks
  - [x] 🟩 Detect circular blocking on add (surface warning, allow it per CRDT requirements)
  - [x] 🟩 Implement "ready" query (not terminal, no uncompleted blockers, scoped to project)
  - [x] 🟩 Add additional filter options to ready query
  - [x] 🟩 Write relationship tests including circular detection (25 tests)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **2.4: Project Repository**
  - [x] 🟩 Create ProjectRepository class
  - [x] 🟩 Implement createProject with slug prefix validation (lowercase, max 10 chars, no hyphens)
  - [x] 🟩 Implement updateProject (name change, default folder change)
  - [x] 🟩 Implement deleteProject (soft delete/archive)
  - [x] 🟩 Implement restoreProject
  - [x] 🟩 Implement getProject, listProjects
  - [x] 🟩 Implement state/type configuration CRUD
  - [ ] 🔲 Prevent default folder deletion while project references it (deferred to Phase 3)
  - [x] 🟩 Write tests (36 tests)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **2.5: Debug CLI Tool**
  - [x] 🟩 Create `tools/task-debug.cjs` script
  - [x] 🟩 Implement: create task, list tasks, show task, update task state
  - [x] 🟩 Implement: create project, list projects
  - [x] 🟩 Useful for manual testing before Phase 5-6
  - [x] 🟩 Write basic tests (36 tests)
  - [x] 🟩 Update PLAN.md

**Implementation Notes:** See [PLAN-PHASE-2.md](./PLAN-PHASE-2.md) for details on differences from original plan (DatabaseAdapter pattern, TaskCache interface naming, slug format details).

---

## Phase 3: Task Views (Desktop)

**Status:** 🟩 Done
**Detailed Plan:** [PLAN-PHASE-3.md](./PLAN-PHASE-3.md)

### Goals

- Create task card component (visually distinct from note cards)
- Build task detail view with description editor and comments
- Integrate tasks into folder views
- Add project management UI in settings

### Tasks

- [x] 🟩 **3.1: Task Card Component** - TaskCard with state, priority, type, slug, blocking indicators
- [x] 🟩 **3.2: Task Detail View** - TaskDetailPanel with metadata, TipTap editor reuse
- [x] 🟩 **3.3: Task Comments Section** - Reused comment system with document-level anchors
- [x] 🟩 **3.4: Task Relationships UI** - Parent/children/blockers/discovered-from with TaskPickerDialog
- [x] 🟩 **3.5: Folder View Integration** - Tasks in NotesListPanel with All/Notes/Tasks toggle
- [x] 🟩 **3.6: Create Task Flow** - CreateTaskDialog with project/folder selection
- [x] 🟩 **3.7: Project Management UI** - ProjectsSettings with state/type configuration
- [x] 🟩 **3.8: Task Search** - Unified search (notes + tasks) with searchUnified API

**Additional Enhancements:**

- [x] 🟩 "All Notes" renamed to "All Notes/Tasks" with tasks visible
- [x] 🟩 useAllTasks hook for fetching all tasks by SD
- [x] 🟩 Test infrastructure fixes (infinite re-render bug, E2E test fixes)

---

## Phase 4: Kanban (Desktop)

**Status:** 🟩 Done
**Detailed Plan:** [PLAN-PHASE-4.md](./PLAN-PHASE-4.md)

### Goals

- Build Kanban board component with drag-and-drop
- Support state-based columns (custom columns deferred)
- Store board configuration per project

### Tasks

- [x] 🟩 **4.1: Kanban Board Data Layer**
  - [x] 🟩 Database schema v13 (kanban_boards, kanban_columns tables)
  - [x] 🟩 BoardRepository for SQLite caching
  - [x] 🟩 IPC methods for boards (preload/api.ts + handlers)
  - [x] 🟩 useProjectBoards hook

- [x] 🟩 **4.2: Kanban Board Components**
  - [x] 🟩 KanbanBoard component with horizontal scrolling
  - [x] 🟩 KanbanColumn component with task count
  - [x] 🟩 DraggableTaskCard with react-dnd
  - [x] 🟩 TaskDragLayer for custom drag preview
  - [x] 🟩 Component tests (KanbanBoard, KanbanColumn)

- [x] 🟩 **4.3: Drag and Drop**
  - [x] 🟩 Drag-and-drop between columns using react-dnd
  - [x] 🟩 State-based board: dropping changes task state
  - [ ] 🔜 Reorder within column (deferred)

- [ ] 🔜 **4.4: Board Configuration UI** (Deferred)
  - [ ] 🔜 Create/edit board dialog
  - [ ] 🔜 Custom filter-based boards
  - [ ] 🔜 Multiple boards per project

- [x] 🟩 **4.5: Project Kanban Integration**
  - [x] 🟩 ProjectKanbanView component with Kanban/List toggle
  - [x] 🟩 ProjectsSection in FolderPanel with close icon indicator
  - [x] 🟩 Auto-create default board on project creation
  - [x] 🟩 Auto-create default board for existing projects
  - [x] 🟩 ProjectsSection component tests (11 tests)

---

## Phase 4-bis: Project CRDT Persistence

**Status:** 🟩 Done
**Revised Plan:** [task-storage-refactor/PLAN-PHASE-4-BIS-REVISED.md](../task-storage-refactor/PLAN-PHASE-4-BIS-REVISED.md)

### What Was Done

Investigation revealed that 90% of Phase 4-bis was already complete but undocumented:

- ✅ ProjectsDoc CRDT implementation
- ✅ ProjectsStorage and log persistence to `<sd>/projects/`
- ✅ Activity logging (`project|0|{seq}`)
- ✅ Database sync state tracking
- ✅ All IPC handlers converted to CRDT
- ✅ Activity-based file watching (explicit directory watching intentionally removed in Phase 9.2)
- ✅ Migration from SQLite-only projects

### Critical Fixes Completed

- [x] 🟩 **Projects load on app startup**
  - Added `loadProjectsDoc()` loop for all SDs in `index.ts`
  - Enables cross-instance project discovery without UI access

- [x] 🟩 **Projects load on SD registration**
  - Added `loadProjectsDoc()` after `loadFolderTree()` in SD registration handler
  - Ensures projects available immediately after adding new SD

### Result

Projects now replicate correctly across instances. The issue was lazy-loading - projects weren't being loaded until the projects UI was accessed, preventing cross-instance discovery.

---

## Phase 5: CLI Infrastructure

**Status:** 🟩 Done
**Detailed Plan:** [PLAN-PHASE-5.md](./PLAN-PHASE-5.md)

### Goals

- Implement instance registry for running Notecove instances
- Create .notecove configuration file system
- Build CLI authentication flow
- Establish CLI-to-app IPC communication

### Tasks

- [ ] 🟥 **5.1: Instance Registry**
  - [ ] 🟥 Define registry location per platform (macOS: `~/Library/Application Support/Notecove/instances/`)
  - [ ] 🟥 Define instance file format (instanceId, profileId, profileName, pid, socketPath)
  - [ ] 🟥 Implement instance registration on app startup
  - [ ] 🟥 Implement instance cleanup on app shutdown
  - [ ] 🟥 Implement stale instance detection (check PID alive)
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.2: CLI Package Setup**
  - [ ] 🟥 Create `packages/cli/` package
  - [ ] 🟥 Set up TypeScript, build config
  - [ ] 🟥 Create CLI entry point (`notecove` command)
  - [ ] 🟥 Add to monorepo workspace
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.3: .notecove Configuration**
  - [ ] 🟥 Define .notecove file format (profileId, projectSlugPrefix, sharedSecret)
  - [ ] 🟥 Implement parent directory search (up to $HOME or /)
  - [ ] 🟥 Implement config file parsing
  - [ ] 🟥 Error message when no .notecove found (with setup instructions)
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.4: CLI Init Command**
  - [ ] 🟥 Implement `notecove profiles` - list available profiles from registry
  - [ ] 🟥 Implement `notecove init --profile <id> --project <slug>`
  - [ ] 🟥 Send auth request to Notecove app
  - [ ] 🟥 Display waiting message until approved
  - [ ] 🟥 On approval, write .notecove file with shared secret
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.5: App Auth Approval UI**
  - [ ] 🟥 Handle incoming CLI auth requests
  - [ ] 🟥 Show approval dialog: "CLI at /path/to/project wants access to project X. Allow?"
  - [ ] 🟥 Generate shared secret on approval
  - [ ] 🟥 Store CLI authorization in app settings
  - [ ] 🟥 Send approval response to CLI
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **5.6: CLI-App Communication**
  - [ ] 🟥 Extend existing web server or add new IPC endpoint
  - [ ] 🟥 Implement request authentication (shared secret)
  - [ ] 🟥 Define JSON API protocol for task operations
  - [ ] 🟥 Write integration tests
  - [ ] 🟥 Update PLAN.md

---

## Phase 6: CLI Task Commands

**Status:** 🟩 Done (Features 95% complete) ⚠️ **Tests Missing (0%)**
**Detailed Plan:** [PLAN-PHASE-6.md](./PLAN-PHASE-6.md)

**Audit Note (2026-02-09):** All CLI commands and backend endpoints are fully functional. However, **zero tests exist** for any CLI commands. This is a critical gap for production readiness. See [Audit Report](../update-task-tracking-plan/AUDIT-REPORT.md#phase-6-cli-task-commands--features-complete-95-tests-missing-0) for details.

### Goals

- Implement full task CRUD via CLI ✅
- Implement list/search/filter commands ✅
- Implement ready command ✅
- Support operation without .notecove file (via CLI args) - Deferred
- **Add CLI command tests** - ⚠️ **NOT DONE**

### Tasks

- [x] 🟩 **6.1: Task CRUD Commands**
  - [x] 🟩 `notecove task create` with all options (state, type, priority, color, folder, parent, block, discovered-from, content)
  - [x] 🟩 `notecove task show` - displays all relationships and description/content
  - [x] 🟩 `notecove task delete` with confirmation
  - [x] 🟩 Handle ambiguous slugs (show matches with titles)
  - [x] 🟩 Slug resolution utilities (resolveSlugOrExit, resolveSlugsOrExit)
  - [ ] 🔜 Write tests (deferred)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **6.2: Task Change Command**
  - [x] 🟩 `notecove task change <slug>` - unified command for task updates
  - [x] 🟩 `--state <state>`, `--priority <1-5>`, `--type <type>`, `--color <color>`, `--title <title>`
  - [x] 🟩 Relationship management in create command (--parent, --block, --discovered-from)
  - [x] 🟩 Display all relationships in show command
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **6.3: Task List/Search Commands**
  - [x] 🟩 `notecove task list` with filters (--state, --priority, --limit)
  - [x] 🟩 `notecove task search <query>` - full text search
  - [x] 🟩 Output formatting (colored dots, priority bars, JSON options)
  - [ ] 🔜 Additional filters (--project, --type, --folder) - deferred
  - [ ] 🔜 Write tests - deferred
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **6.4: Ready Command**
  - [x] 🟩 `notecove task ready` - shows unblocked tasks
  - [x] 🟩 Show tasks not in terminal state without uncompleted blockers
  - [ ] 🔜 Surface circular blocking warnings - deferred
  - [x] 🟩 Scoped to current project by default
  - [ ] 🔜 Priority grouping - deferred
  - [ ] 🔜 Write tests - deferred
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **6.5: Task Comment Commands**
  - [x] 🟩 `notecove task comments <slug>` - list comments with threads and replies
  - [ ] ⚠️ `notecove task comment <slug> <message>` - NOT IMPLEMENTED (requires Yjs, not suitable for CLI)
  - [ ] 🔜 Write tests - deferred
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **6.6: Project Commands (Read-Only)**
  - [x] 🟩 `notecove project list` - list all projects with stats
  - [x] 🟩 `notecove project show <slug>` - show project details
  - [x] 🟩 Note: No create/delete from CLI (use desktop app)
  - [ ] 🔜 Show state/type details (not just counts) - deferred
  - [ ] 🔜 Write tests - deferred
  - [x] 🟩 Update PLAN.md

- [ ] 🔜 **6.7: No-Config Operation** (Deferred)
  - [ ] 🔜 Support `--profile <id> --project <slug>` overrides
  - [ ] 🔜 Include full command in app approval prompt for copy-paste
  - [ ] 🔜 Write tests
  - [ ] 🟥 Update PLAN.md

---

## Phase 7: iOS Support

**Status:** 🟨 ~65% Done (Core features working, Kanban/project mgmt pending)
**Detailed Plan:** [PLAN-PHASE-7.md](./PLAN-PHASE-7.md)

**Audit Note (2026-02-09):** Core task tracking for iOS is implemented and functional. Task models, list view, detail view, and CRDT sync are working. Missing: Kanban board view and project management UI. See [Audit Report](../update-task-tracking-plan/AUDIT-REPORT.md#phase-7-ios-support--partial-60-70) for details.

### Goals

- Extend iOS bridge for task operations ✅
- Build task views for iOS ✅ (list/detail done, Kanban pending)
- Ensure task sync works on iOS ✅

### Tasks

- [ ] 🟥 **7.1: iOS Bridge Extensions**
  - [ ] 🟥 Extend NoteCoveBridge with task-specific methods
  - [ ] 🟥 extractTaskMetadata()
  - [ ] 🟥 createTask(), updateTaskState(), etc.
  - [ ] 🟥 extractProjectMetadata(), getProjects()
  - [ ] 🟥 Write bridge tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **7.2: Swift Task Models**
  - [ ] 🟥 Define Task struct in Swift
  - [ ] 🟥 Define Project struct in Swift
  - [ ] 🟥 Define TaskState, TaskType as dynamic (from project config)
  - [ ] 🟥 Write model tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **7.3: iOS Task Card View**
  - [ ] 🟥 Create TaskCardView SwiftUI component
  - [ ] 🟥 Differentiate from NoteCardView
  - [ ] 🟥 Show task-specific info (state, priority, project)
  - [ ] 🟥 Write view tests
  - [ ] 🟥 Write XCTest UI tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **7.4: iOS Task Detail View**
  - [ ] 🟥 Create TaskDetailView
  - [ ] 🟥 State/priority/type pickers (dynamic from project config)
  - [ ] 🟥 Show created/modified timestamps
  - [ ] 🟥 Reuse existing editor for description (same real-time collab)
  - [ ] 🟥 Comments section
  - [ ] 🟥 Write tests
  - [ ] 🟥 Write XCTest UI tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **7.5: iOS Folder View Integration**
  - [ ] 🟥 Mix tasks with notes in folder list
  - [ ] 🟥 Filter options (all/notes/tasks)
  - [ ] 🟥 Sort by state, priority, created, modified
  - [ ] 🟥 Write tests
  - [ ] 🟥 Write XCTest UI tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **7.6: iOS Kanban View**
  - [ ] 🟥 Create KanbanBoardView for iOS
  - [ ] 🟥 Horizontal scrolling columns
  - [ ] 🟥 Drag-and-drop (iOS gesture support)
  - [ ] 🟥 Write tests
  - [ ] 🟥 Write XCTest UI tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **7.7: iOS Project Management**
  - [ ] 🟥 Project list view
  - [ ] 🟥 Project detail/settings (state/type config)
  - [ ] 🟥 Create project flow
  - [ ] 🟥 Write tests
  - [ ] 🟥 Write XCTest UI tests
  - [ ] 🟥 Update PLAN.md

---

## Phase 8: Virtual Folders

**Status:** 🟥 To Do
**Detailed Plan:** [PLAN-PHASE-8.md](./PLAN-PHASE-8.md)

### Goals

- Implement saved search/filter/sort views (virtual folders)
- Apply to both notes and tasks
- Enable advanced filtering in folder views

### Tasks

- [ ] 🟥 **8.1: Virtual Folder Data Model**
  - [ ] 🟥 Define VirtualFolder interface (id, name, filter, sort, icon)
  - [ ] 🟥 Define Filter interface (type, folder scope, task attributes, text search)
  - [ ] 🟥 Define Sort interface (field, direction)
  - [ ] 🟥 Store in SD (CRDT for sync)
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **8.2: Filter Engine**
  - [ ] 🟥 Implement filter evaluation for notes
  - [ ] 🟥 Implement filter evaluation for tasks
  - [ ] 🟥 Combine filters (AND/OR logic)
  - [ ] 🟥 Write comprehensive filter tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **8.3: Virtual Folder Repository**
  - [ ] 🟥 Create VirtualFolderRepository
  - [ ] 🟥 CRUD operations
  - [ ] 🟥 Execute virtual folder query
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **8.4: Desktop Virtual Folder UI**
  - [ ] 🟥 Show virtual folders in sidebar
  - [ ] 🟥 Create/edit virtual folder dialog
  - [ ] 🟥 Filter builder UI
  - [ ] 🟥 Sort configuration
  - [ ] 🟥 Write tests
  - [ ] 🟥 Write Playwright E2E tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **8.5: Folder View Sorting/Filtering**
  - [ ] 🟥 Add sort dropdown to folder views
  - [ ] 🟥 Add filter dropdown to folder views
  - [ ] 🟥 Remember sort/filter per folder
  - [ ] 🟥 Write tests
  - [ ] 🟥 Write Playwright E2E tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **8.6: iOS Virtual Folders**
  - [ ] 🟥 Bridge extensions for virtual folders
  - [ ] 🟥 Virtual folder list in iOS
  - [ ] 🟥 Virtual folder creation UI
  - [ ] 🟥 Write tests
  - [ ] 🟥 Write XCTest UI tests
  - [ ] 🟥 Update PLAN.md

---

## Phase 9: CLI Document Access

**Status:** 🟥 To Do
**Detailed Plan:** [PLAN-PHASE-9.md](./PLAN-PHASE-9.md)

### Goals

- Add folder access control to Notecove app
- Implement document/folder CLI commands
- Enable CLI to manage notes in allowed folders

### Tasks

- [ ] 🟥 **9.1: Folder Access Control**
  - [ ] 🟥 Add folder allowlist to CLI authorization settings (in Notecove app)
  - [ ] 🟥 UI to configure per-CLI-project folder access
  - [ ] 🟥 Inherit access to subfolders
  - [ ] 🟥 Validate access on each CLI request
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **9.2: CLI Document Commands**
  - [ ] 🟥 `notecove note list [--folder <id>]`
  - [ ] 🟥 `notecove note show <id>`
  - [ ] 🟥 `notecove note create <title> [--folder <id>]`
  - [ ] 🟥 `notecove note edit <id>` - update title/content
  - [ ] 🟥 `notecove note delete <id>`
  - [ ] 🟥 `notecove note search <query>`
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **9.3: CLI Folder Commands**
  - [ ] 🟥 `notecove folder list`
  - [ ] 🟥 `notecove folder show <id>`
  - [ ] 🟥 `notecove folder create <name> [--parent <id>]`
  - [ ] 🟥 `notecove folder delete <id>`
  - [ ] 🟥 Write tests
  - [ ] 🟥 Update PLAN.md

---

## Phase 10: New Attachments

**Status:** 🟨 ~35% Done (Infrastructure complete, PDF/video pending)
**Detailed Plan:** [PLAN-PHASE-10.md](./PLAN-PHASE-10.md)

**Audit Note (2026-02-09):** Generic attachment infrastructure is implemented (attachment-handlers.ts with CRUD operations, ordinal-based storage, integration tests). Only image support is complete. PDF and video support not started. See [Audit Report](../update-task-tracking-plan/AUDIT-REPORT.md#phase-10-new-attachments--partial-30-40) for details.

### Goals

- Add PDF attachment support
- Add video attachment support
- Enable for both notes and tasks

### Tasks

- [x] 🟩 **10.1: Attachment Infrastructure** (audit discovered this is done)
  - [x] 🟩 Generalize image storage to attachment storage
  - [x] 🟩 Ordinal-based attachment storage in note/task directories
  - [x] 🟩 CRUD operations (save, read, delete, list, exists)
  - [x] 🟩 Integration tests (media-attachment-integration.test.ts)
  - [ ] 🟥 Define AttachmentType enum (image, pdf, video) - still needed
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **10.2: PDF Support**
  - [ ] 🟥 Implement PDF storage (content-addressable like images)
  - [ ] 🟥 PDF thumbnail generation
  - [ ] 🟥 PDF viewer component (desktop)
  - [ ] 🟥 PDF insertion in TipTap editor
  - [ ] 🟥 Write tests
  - [ ] 🟥 Write Playwright E2E tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **10.3: Video Support**
  - [ ] 🟥 Implement video storage
  - [ ] 🟥 Video thumbnail generation
  - [ ] 🟥 Video player component (desktop)
  - [ ] 🟥 Video insertion in TipTap editor
  - [ ] 🟥 Write tests
  - [ ] 🟥 Write Playwright E2E tests
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **10.4: iOS Attachment Support**
  - [ ] 🟥 Bridge extensions for attachments
  - [ ] 🟥 PDF viewer for iOS
  - [ ] 🟥 Video player for iOS
  - [ ] 🟥 Write tests
  - [ ] 🟥 Write XCTest UI tests
  - [ ] 🟥 Update PLAN.md

---

## Phase 11: Website Documentation

**Status:** 🟨 ~50% Done (Task/CLI docs complete, feature lists pending)
**Detailed Plan:** [PLAN-PHASE-11.md](./PLAN-PHASE-11.md)

**Audit Note (2026-02-09):** Comprehensive documentation exists for task tracking (`website/features/tasks-projects.md`) and CLI (`website/features/cli.md`). Feature list updates not done. See [Audit Report](../update-task-tracking-plan/AUDIT-REPORT.md#phase-11-website-documentation--partial-50) for details.

### Goals

- Create task tracking feature page ✅ (exists as tasks-projects.md)
- Update feature lists for desktop and iOS

### Tasks

- [x] 🟩 **11.1: Task Tracking Feature Page** (audit discovered this is done)
  - [x] 🟩 Created `website/features/tasks-projects.md` (comprehensive docs)
  - [x] 🟩 Document task features (states, relationships, etc.)
  - [x] 🟩 Document Kanban boards
  - [x] 🟩 Document CLI usage
  - [ ] 🔜 Add screenshots (could be improved)
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **11.2: Feature List Updates**
  - [ ] 🟥 Add task tracking to desktop feature list
  - [ ] 🟥 Add task tracking to iOS feature list (when iOS section exists)
  - [ ] 🟥 Update PLAN.md

- [x] 🟩 **11.3: CLI Documentation** (audit discovered this is done)
  - [x] 🟩 Created `website/features/cli.md`
  - [x] 🟩 Document all commands
  - [x] 🟩 Document setup/init process
  - [ ] 🟥 Update PLAN.md

---

## Phase 12: Fix Flaky Tests

**Status:** 🟥 To Do

### Goals

Fix pre-existing flaky unit tests that are currently failing intermittently. These failures existed before the task tracking work began and are unrelated to task features.

### Tasks

- [ ] 🟥 **12.1: Fix App.test.tsx Timeout**
  - [ ] 🟥 Investigate why tiptap-editor isn't rendering in tests
  - [ ] 🟥 Fix React rendering race condition
  - [ ] 🟥 Ensure test waits properly for async initialization
  - [ ] 🟥 Add more robust test setup if needed
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **12.2: Fix EditorPanel.test.tsx Timeout**
  - [ ] 🟥 Same issue as App.test.tsx - tiptap-editor not found
  - [ ] 🟥 Apply same fix as 12.1
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **12.3: Fix crdt-manager.test.ts Race Condition**
  - [ ] 🟥 Fix timing-sensitive concurrent applyUpdate test
  - [ ] 🟥 Make test more deterministic (reduce reliance on setTimeout)
  - [ ] 🟥 Consider using mock timers or better synchronization
  - [ ] 🟥 Update PLAN.md

### Notes

These tests were failing before Phase 4-bis work:

- Pre-existing failures confirmed by testing on main branch
- Not blocking current work per project guidelines
- Should be fixed to improve CI stability
- May require significant refactoring of test setup

---

## Deferred Items

(Items not in this plan - documented for future reference)

- **Calendar view**: No current design, defer to future
- **Stickers**: Requirements unclear, defer to future
- **Headless Notecove**: For CLI-only environments, separate project

---

## Risk Assessment

| Risk                                        | Likelihood | Impact | Mitigation                                                                  |
| ------------------------------------------- | ---------- | ------ | --------------------------------------------------------------------------- |
| Schema migration complexity                 | Medium     | High   | Comprehensive migration tests, backup before migration                      |
| CRDT conflict in task state                 | Medium     | Medium | State change is last-writer-wins, document behavior                         |
| CLI auth security                           | Low        | High   | Use cryptographically secure secrets, validate on every request             |
| iOS drag-drop complexity                    | Medium     | Medium | Use proven iOS gesture libraries, test thoroughly                           |
| Circular blocking detection                 | Low        | Medium | Detect on add, surface clearly in UI, handle gracefully                     |
| User-defined states complexity              | Medium     | Medium | Start with simple defaults (TODO, DOING, DONE), make customization optional |
| E2E test flakiness                          | High       | Medium | Use robust selectors, add retries, run in CI                                |
| Real-time collab conflicts in task metadata | Low        | Medium | Task metadata changes are infrequent, last-write-wins acceptable            |

---

## Dependencies

```
Phase 1 (Foundation)
    ↓
Phase 2 (Core Task System + Debug CLI)
    ↓
Phase 3 (Task Views) ──────────────┐
    ↓                              │
Phase 4 (Kanban) ←─────────────────┘
    ↓
Phase 5 (CLI Infrastructure)
    ↓
Phase 6 (CLI Task Commands)

Phase 7 (iOS) can start after Phase 2

Phase 8 (Virtual Folders) can start after Phase 3

Phase 9 (CLI Document Access) requires Phase 5 + Phase 6

Phase 10 (New Attachments) can start after Phase 3

Phase 11 (Website) should be done last
```

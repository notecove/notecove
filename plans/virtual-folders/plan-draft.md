# Smart Folders Implementation Plan

**Overall Progress:** `0%`

**Original Prompt:** See plans/virtual-folders/PROMPT.md

**Questions & Decisions:**

- Questions Round 1 (note: jf4bj3p9ggpc1w1r8jktj5t2c0)
- Questions Round 2 (note: pvd1bxm0w0874yhce45gzskzyf)

**User-Facing Name:** "Smart Folders" (code may use `virtual-folder` internally for consistency with existing references)

---

## Summary of Decisions

- **Storage**: New singleton CRDT doc per SD at `{SD}/virtual-folders/`
- **Filter execution**: Server-side SQL (translate FilterConfig to SQL queries)
- **Tags**: Included in FilterConfig (include/exclude)
- **UI**: Separate collapsible "Smart Folders" section in sidebar
- **Manual ordering**: Both notes and tasks, per-folder, new items at top, as a sort option, for real and smart folders
- **Icons**: Fixed expandable set
- **Platforms**: Desktop + CLI now, iOS as later sub-phase
- **Filter approach**: Build on existing primitives (ViewFilter, DateFilter, TagFilter)
- **ADRs**: Update for new data items

---

## Phase Overview

| Phase | Name                                 | Status                     | Description                                                     |
| ----- | ------------------------------------ | -------------------------- | --------------------------------------------------------------- |
| 1     | Foundation                           | 🟥 To Do                   | Types, CRDT doc, schema migration, storage manager, ADR updates |
| 2     | Filter Engine (SQL)                  | 🟥 To Do                   | SQL query builder from FilterConfig                             |
| 3     | Sort Engine + Manual Ordering        | 🟥 To Do                   | SQL ORDER BY, manual position for notes + smart folder items    |
| 4     | Repository + IPC                     | 🟥 To Do                   | CRUD, query execution, IPC handlers, activity logging           |
| 5     | Desktop UI - Smart Folders           | 🟥 To Do                   | Sidebar section, create/edit dialog, filter/sort builders       |
| 6     | Desktop UI - Folder View Sort/Filter | 🟥 To Do                   | Inline controls, manual drag-reorder, preference persistence    |
| 7     | CLI Commands                         | 🟥 To Do                   | smart-folder list/create/show/query/delete                      |
| 8     | iOS Support                          | 🟥 To Do (later sub-phase) | Bridge, Swift models, views                                     |
| 9     | Website Documentation                | 🟥 To Do                   | Feature page, feature list updates                              |

---

## Phase 1: Foundation

### 1.1: Define Smart Folder Types

File: `packages/shared/src/types/smart-folder-types.ts`

- SmartFolder interface (id, name, icon, filter, sort, sdId, created, modified)
- SmartFolderIcon type (fixed set: folder, star, flag, clock, archive, inbox, tag, bookmark, lightning, filter)
- FilterConfig interface:
  - itemTypes: ('note' | 'task')[]
  - folderIds: UUID[] | null (null = all folders)
  - includeSubfolders: boolean
  - tagFilter: { includeTagIds: string[] | null, excludeTagIds: string[] | null } | null
  - task?: TaskFilterConfig (project, state, terminal, type, priority range, relationships, colors)
  - textSearch: string | null
  - dateFilters: { createdAfter/Before, modifiedAfter/Before } | null
  - combineMode: 'and' | 'or'
- SortConfig interface:
  - field: SortField (title, created, modified, state, priority, type, project, manual)
  - direction: 'asc' | 'desc'
  - secondaryField?: SortField
  - secondaryDirection?: 'asc' | 'desc'
- Default filter and sort constants

**TDD:**

- [ ] 🟥 Write tests for type validation helpers (validateFilterConfig, validateSortConfig)
- [ ] 🟥 Implement types and validation
- [ ] 🟥 Grep for and update all test mocks if any shared types are modified

### 1.2: Database Schema Migration (v25)

New tables:

- `smart_folders` (id, sd_id, name, icon, filter_json, sort_json, created, modified, deleted)
- `smart_folder_sync_state` (sd_id, vector_clock, document_state, updated_at)
- `smart_folder_item_positions` (smart_folder_id, item_id, item_type, position) - for manual ordering in smart folders

Schema changes:

- Add `list_position` TEXT column to `notes` table (for manual ordering in real folders, matching tasks' existing `listPosition`)

**TDD:**

- [ ] 🟥 Write migration test (v24 -> v25)
- [ ] 🟥 Implement schema migration
- [ ] 🟥 Grep for and update all test mocks/fixtures for schema changes

### 1.3: SmartFolderDoc CRDT

File: `packages/shared/src/crdt/smart-folder-doc.ts`

Singleton CRDT doc per SD. Y.Map of smart folders. Methods: createFolder, updateFolder, deleteFolder, getFolder, getAllFolders, onChange.

**TDD:**

- [ ] 🟥 Write tests for CRDT operations (create, update, delete, get, getAll, change subscription)
- [ ] 🟥 Write tests for CRDT merge (two instances creating/editing concurrently)
- [ ] 🟥 Implement SmartFolderDoc
- [ ] 🟥 Update plan

### 1.4: Smart Folder Storage Manager

File: `packages/shared/src/storage/smart-folder-storage.ts`

Following the pattern of ProjectsStorage/FolderStorageManager:

- Load/save CRDT doc from `{SD}/virtual-folders/logs/` and `snapshots/`
- Activity log entries: `virtual-folder|0|{seq}`
- Vector clock tracking
- Snapshot creation and cleanup

**TDD:**

- [ ] 🟥 Write storage integration tests
- [ ] 🟥 Implement SmartFolderStorage
- [ ] 🟥 Update plan

### 1.5: ADR Updates

- Update ADR/storage/format-design.md with virtual-folders storage path and format
- Update ADR/storage/yjs-sync-architecture.md with virtual-folder activity log entry type
- Create or update ADR entries for smart folder architecture

- [ ] 🟥 Update ADRs
- [ ] 🟥 Update plan

---

## Phase 2: Filter Engine (SQL)

### 2.1: SQL Filter Query Builder

File: `packages/shared/src/filters/sql-filter-builder.ts`

Translates FilterConfig into SQL WHERE clauses + JOINs. Must handle:

- Item type filtering (notes only, tasks only, both)
- Folder scope (specific folders, with/without subfolders)
- Tag filtering (include/exclude via note_tags JOIN)
- Text search (FTS5 integration)
- Date range filters (created/modified)
- Task-specific filters (project, state, terminal, type, priority range, relationships, colors)
- AND/OR combination mode

**TDD:**

- [ ] 🟥 Write tests for each filter type in isolation
- [ ] 🟥 Write tests for combined filters (AND/OR)
- [ ] 🟥 Write tests for edge cases (empty filters, null values, no matching items)
- [ ] 🟥 Implement SQL filter builder
- [ ] 🟥 Update plan

### 2.2: Database Query Methods

Add to existing repositories:

- `queryByFilter(sdId, filterConfig, sortConfig, limit?)` - executes FilterConfig as SQL
- Should return unified results (notes + tasks) with common shape

**TDD:**

- [ ] 🟥 Write integration tests against real SQLite database
- [ ] 🟥 Implement query methods
- [ ] 🟥 Grep for and update all test mocks for repository changes
- [ ] 🟥 Update plan

---

## Phase 3: Sort Engine + Manual Ordering

### 3.1: SQL Sort Builder

File: `packages/shared/src/filters/sql-sort-builder.ts`

Translates SortConfig into SQL ORDER BY clauses. Handles:

- All sort fields (title, created, modified, state, priority, type, project, manual)
- Primary + secondary sort
- Direction (asc/desc)
- Pinned items always first (regardless of sort)
- Manual sort reads position from `list_position` (real folders) or `smart_folder_item_positions` (smart folders)

**TDD:**

- [ ] 🟥 Write tests for each sort field
- [ ] 🟥 Write tests for manual sort ordering
- [ ] 🟥 Write tests for pinned-first behavior
- [ ] 🟥 Implement SQL sort builder
- [ ] 🟥 Update plan

### 3.2: Manual Position Management

For real folders:

- Use `list_position` column on notes (new) and `listPosition` on tasks (existing)
- Use fractional indexing (like Kanban positions) to avoid rewriting all positions on reorder
- New items get position before the current first item

For smart folders:

- Use `smart_folder_item_positions` table
- Same fractional indexing approach
- Orphaned positions (items no longer matching filter) cleaned up lazily

**TDD:**

- [ ] 🟥 Write tests for position assignment (new item at top)
- [ ] 🟥 Write tests for position update (drag-reorder)
- [ ] 🟥 Write tests for orphan cleanup
- [ ] 🟥 Implement position management
- [ ] 🟥 Grep for and update all test mocks for note schema changes
- [ ] 🟥 Update plan

---

## Phase 4: Repository + IPC

### 4.1: Smart Folder Repository

File: `packages/shared/src/repositories/smart-folder-repository.ts` or extend existing repository pattern.

CRUD operations backed by CRDT + SQLite cache:

- createSmartFolder, updateSmartFolder, deleteSmartFolder
- getSmartFolder, getSmartFolders (by SD)
- executeQuery (delegates to SQL filter/sort builders)

**TDD:**

- [ ] 🟥 Write tests for all CRUD operations
- [ ] 🟥 Write tests for query execution
- [ ] 🟥 Implement repository
- [ ] 🟥 Update plan

### 4.2: IPC Handlers

New IPC channels:

- `smart-folder:list` (sdId) -> SmartFolder[]
- `smart-folder:get` (id) -> SmartFolder
- `smart-folder:create` (sdId, name, icon, filter, sort) -> SmartFolder
- `smart-folder:update` (id, updates) -> SmartFolder
- `smart-folder:delete` (id) -> void
- `smart-folder:query` (id, limit?) -> (NoteCache | TaskCache)[]
- `smart-folder:update-position` (smartFolderId, itemId, newPosition) -> void

Also add to preload/api.ts and electron.d.ts.

**TDD:**

- [ ] 🟥 Write IPC handler tests
- [ ] 🟥 Implement handlers
- [ ] 🟥 Add to preload API
- [ ] 🟥 Update plan

### 4.3: Activity Logging + Sync Integration

- Register `virtual-folder` activity type in activity log scanner
- Load SmartFolderDoc on app startup (like projects, folders)
- Load on SD registration
- Poll for cross-instance changes

**TDD:**

- [ ] 🟥 Write sync integration tests
- [ ] 🟥 Implement activity logging
- [ ] 🟥 Implement startup loading
- [ ] 🟥 Update plan

---

## Phase 5: Desktop UI - Smart Folders

### 5.1: Smart Folders Sidebar Section

File: `packages/desktop/src/renderer/src/components/SmartFolderPanel/SmartFolderPanel.tsx`

- Collapsible "Smart Folders" section below folder tree
- Lists all smart folders with icons and names
- Create button (+)
- Context menu (edit, delete)
- Click selects smart folder and shows results in NotesListPanel

**TDD:**

- [ ] 🟥 Write component tests (render, select, context menu)
- [ ] 🟥 Implement SmartFolderPanel
- [ ] 🟥 Integrate into LeftSidebar
- [ ] 🟥 Write E2E test for smart folder visibility in sidebar
- [ ] 🟥 Update plan

### 5.2: Smart Folder Create/Edit Dialog

File: `packages/desktop/src/renderer/src/components/SmartFolderDialog/SmartFolderDialog.tsx`

- Name input + icon picker
- Tabbed interface: Filter | Sort
- Save/Cancel
- Edit mode (pre-fills existing smart folder)

**TDD:**

- [ ] 🟥 Write component tests
- [ ] 🟥 Implement dialog
- [ ] 🟥 Write E2E test for create flow
- [ ] 🟥 Write E2E test for edit flow
- [ ] 🟥 Update plan

### 5.3: Filter Builder Component

File: `packages/desktop/src/renderer/src/components/SmartFolderDialog/FilterBuilder.tsx`

UI for constructing FilterConfig:

- Item type toggles (notes/tasks)
- Folder scope selector with subfolder toggle
- Tag include/exclude (reuse existing tag picker)
- Text search input
- Date range pickers
- Task-specific filters (project, state, priority, type, blockers)
- AND/OR mode selector

**TDD:**

- [ ] 🟥 Write component tests for each filter section
- [ ] 🟥 Implement FilterBuilder
- [ ] 🟥 Update plan

### 5.4: Sort Builder Component

File: `packages/desktop/src/renderer/src/components/SmartFolderDialog/SortBuilder.tsx`

UI for constructing SortConfig:

- Primary sort field + direction dropdown
- Secondary sort field + direction dropdown
- "Manual" sort option

**TDD:**

- [ ] 🟥 Write component tests
- [ ] 🟥 Implement SortBuilder
- [ ] 🟥 Update plan

### 5.5: Smart Folder Results View

Integrate with existing NotesListPanel - when a smart folder is selected:

- Execute the smart folder's query via IPC
- Display results in NotesListPanel (same card rendering)
- Support drag-reorder when sort is "manual"
- Show smart folder name in header

**TDD:**

- [ ] 🟥 Write integration tests
- [ ] 🟥 Implement results view integration
- [ ] 🟥 Write E2E test for filtering results
- [ ] 🟥 Write E2E test for manual reorder in smart folder
- [ ] 🟥 Update plan

---

## Phase 6: Desktop UI - Folder View Sort/Filter

### 6.1: Sort/Filter Controls in Folder View Header

File: Update `NotesListPanelHeader.tsx` or create `FolderViewControls.tsx`

Add inline dropdowns to folder view:

- Filter: All items / Notes only / Tasks only (extends existing ViewFilter)
- Sort: Modified (newest/oldest), Created (newest/oldest), Title (A-Z/Z-A), Priority (high/low), Manual
- These controls work for any real folder view

**TDD:**

- [ ] 🟥 Write component tests
- [ ] 🟥 Implement sort/filter controls
- [ ] 🟥 Write E2E test for filter switching
- [ ] 🟥 Write E2E test for sort changing
- [ ] 🟥 Update plan

### 6.2: Manual Drag-Reorder in Folder Views

When sort is "Manual":

- Enable drag-and-drop reordering of items in the list
- Persist position via `list_position` (notes) / `listPosition` (tasks)
- New items appear at top
- Reuse react-dnd (already used for Kanban)

**TDD:**

- [ ] 🟥 Write drag-reorder tests
- [ ] 🟥 Implement drag-reorder
- [ ] 🟥 Write E2E test for drag-reorder
- [ ] 🟥 Update plan

### 6.3: Per-Folder Preference Persistence

Store sort/filter preferences per folder:

- Could be in local storage (fast, per-device) or CRDT (synced)
- Start with local storage, consider CRDT later
- Preference: { folderId, sortField, sortDirection, viewFilter }

**TDD:**

- [ ] 🟥 Write preference persistence tests
- [ ] 🟥 Implement persistence
- [ ] 🟥 Write E2E test for preference persistence across navigation
- [ ] 🟥 Update plan

---

## Phase 7: CLI Commands

### 7.1: CLI Smart Folder Commands

New subcommand: `notecove smart-folder` (or `sf` alias)

Commands:

- `notecove smart-folder list` - list all smart folders
- `notecove smart-folder show <id>` - show smart folder details (name, filter, sort config)
- `notecove smart-folder create <name> [--filter-json <json>] [--sort-field <field>] [--sort-dir <dir>]` - create smart folder
- `notecove smart-folder query <id> [--limit <n>]` - execute query, show matching items
- `notecove smart-folder delete <id>` - delete smart folder

### 7.2: API Client Extensions

Add smart folder methods to `packages/cli/src/client/api-client.ts`

### 7.3: Backend Endpoints

Add HTTP endpoints to CLI server for smart folder operations.

**TDD:**

- [ ] 🟥 Write CLI command tests
- [ ] 🟥 Write API client tests
- [ ] 🟥 Write endpoint tests
- [ ] 🟥 Implement CLI commands
- [ ] 🟥 Implement API client methods
- [ ] 🟥 Implement endpoints
- [ ] 🟥 Update plan

---

## Phase 8: iOS Support (Later Sub-Phase)

### 8.1: Bridge Extensions

- Add smart folder methods to iOS bridge (getSmartFolders, createSmartFolder, executeQuery, etc.)

### 8.2: Swift Models

- SmartFolder, FilterConfig, SortConfig structs

### 8.3: Smart Folder List View

- SwiftUI list with create button, navigation to results

### 8.4: Smart Folder Editor View

- Form-based filter and sort configuration

### 8.5: UI Tests

- XCTest coverage

**TDD for each sub-step as per standard.**

- [ ] 🟥 All iOS tasks (detailed breakdown when this phase begins)
- [ ] 🟥 Update plan

---

## Phase 9: Website Documentation

- [ ] 🟥 Create or update feature page for Smart Folders
- [ ] 🟥 Document: what are smart folders, how to create them, filter options, sort options, manual ordering
- [ ] 🟥 Update desktop feature list
- [ ] 🟥 Note iOS as "coming soon" for smart folders
- [ ] 🟥 Update plan

---

## Dependencies

```
Phase 1 (Foundation)
    ↓
Phase 2 (Filter Engine) ──┐
    ↓                     │
Phase 3 (Sort + Manual)   │
    ↓                     │
Phase 4 (Repository + IPC)←┘
    ↓
Phase 5 (Desktop Smart Folders) ──┐
    ↓                             │
Phase 6 (Folder View Sort/Filter) │
                                  │
Phase 7 (CLI) ← Phase 4          │
                                  │
Phase 8 (iOS) ← Phase 4          │
                                  │
Phase 9 (Website) ← Phase 5 + 6 ─┘
```

## Design Compliance

- **ADR/storage/format-design.md**: Virtual folders stored as singleton CRDT in `{SD}/virtual-folders/` with log/snapshot pattern ✓
- **ADR/storage/Storage_Implementation_Tenets.md**: Base32 IDs, single-writer logs, activity-based discovery ✓
- **ADR/storage/yjs-sync-architecture.md**: Activity log entry `virtual-folder|0|{seq}`, polling-based sync ✓
- **ADR/testing/README.md**: Unit tests + E2E + multi-instance sync tests planned ✓

# Smart Folders - Finalized Implementation Plan

**Overall Progress:** `63%`

**Original Prompt:** See plans/virtual-folders/PROMPT.md

**Questions & Decisions:**

- Questions Round 1 (note: jf4bj3p9ggpc1w1r8jktj5t2c0)
- Questions Round 2 (note: pvd1bxm0w0874yhce45gzskzyf)
- Plan Critique (note: 4hvm4jpbw1659dap3hwxknawnq)

**User-Facing Name:** "Smart Folders" (code uses `smart-folder` internally)

---

## Summary of Decisions

- **Storage**: New singleton CRDT doc per SD at `{SD}/virtual-folders/`
- **Filter execution**: Server-side SQL (translate FilterConfig to SQL queries)
- **Tags**: Included in FilterConfig (include/exclude)
- **UI**: Separate collapsible "Smart Folders" section in sidebar
- **Navigation**: `smart-folder:{id}` pattern (like `recently-deleted:`)
- **Manual ordering**: Both notes and tasks, per-folder, new items at top, as a sort option, for real and smart folders
- **Manual ordering sync**: Note listPosition already in NoteDoc CRDT; smart folder item positions stored in SmartFolderDoc CRDT, cached in SQLite
- **Icons**: Fixed expandable set
- **Platforms**: Desktop + CLI now, iOS as later sub-phase
- **Filter approach**: Build on existing primitives (ViewFilter, DateFilter, TagFilter)
- **ADRs**: Update for new data items
- **SQL safety**: All filter queries use parameterized queries exclusively

---

## Phase Overview

| Phase | Name                                 | Status         | Description                                                                                 |
| ----- | ------------------------------------ | -------------- | ------------------------------------------------------------------------------------------- |
| 1     | Foundation                           | 🟩 Complete    | Types, CRDT doc (with position maps), schema v25, storage manager, ADR updates              |
| 2     | Query Engine                         | 🟩 Complete    | SQL filter + sort builder, manual ordering positions, debug tool                            |
| 3     | Repository + IPC                     | 🟩 Complete    | CRUD, query execution, IPC handlers, activity logging, sync, navigation routing             |
| 4     | Desktop UI - Smart Folders           | 🟩 Complete    | Sidebar section, navigation routing, create/edit dialog, filter/sort builders, results view |
| 5     | Desktop UI - Folder View Sort/Filter | 🟨 In Progress | Inline controls, manual drag-reorder, preference persistence                                |
| 6     | CLI Commands                         | 🟥 To Do       | smart-folder list/show/create/query/delete                                                  |
| 7     | iOS Support (later sub-phase)        | 🟥 To Do       | Bridge, Swift models, views                                                                 |
| 8     | Website Documentation                | 🟥 To Do       | Feature page, feature list updates                                                          |

---

## Phase 1: Foundation

### 1.1: Define Smart Folder Types

File: `packages/shared/src/types/smart-folder-types.ts`

```typescript
interface SmartFolder {
  id: UUID; // 26-char Crockford base32
  name: string;
  icon: SmartFolderIcon;
  filter: FilterConfig;
  sort: SortConfig;
  sdId: UUID;
  created: number;
  modified: number;
}

type SmartFolderIcon =
  | 'folder'
  | 'star'
  | 'flag'
  | 'clock'
  | 'archive'
  | 'inbox'
  | 'tag'
  | 'bookmark'
  | 'lightning'
  | 'filter';

interface FilterConfig {
  version: 1; // For future migration of stored configs
  itemTypes: ('note' | 'task')[];
  folderIds: UUID[] | null; // null = all folders
  includeSubfolders: boolean;
  tagFilter: {
    includeTagIds: string[] | null;
    excludeTagIds: string[] | null;
  } | null;
  task?: TaskFilterConfig;
  textSearch: string | null;
  createdAfter: number | null;
  createdBefore: number | null;
  modifiedAfter: number | null;
  modifiedBefore: number | null;
  combineMode: 'and' | 'or';
}

interface TaskFilterConfig {
  projectIds: UUID[] | null;
  stateIds: string[] | null;
  isTerminal: boolean | null;
  typeIds: string[] | null;
  minPriority: number | null;
  maxPriority: number | null;
  hasParent: boolean | null;
  hasChildren: boolean | null;
  hasBlockers: boolean | null;
  hasUncompletedBlockers: boolean | null;
  colors: string[] | null;
}

interface SortConfig {
  field: SortField;
  direction: 'asc' | 'desc';
  secondaryField?: SortField;
  secondaryDirection?: 'asc' | 'desc';
}

type SortField =
  | 'title'
  | 'created'
  | 'modified'
  | 'state'
  | 'priority'
  | 'type'
  | 'project'
  | 'manual';
```

Also: Default filter/sort constants, validation helpers (validateFilterConfig, validateSortConfig).

**TDD (RED then GREEN):**

- [x] 🟩 Write tests for type validation helpers → verify they FAIL (46 tests)
- [x] 🟩 Implement types and validation → verify tests PASS
- [x] 🟩 Update plan

**Implementation notes:**

- Used `Y.Map<string>` for itemPositions instead of JSON string (per plan's original JSON approach) to enable per-item CRDT merging for concurrent position updates.

### 1.2: SmartFolderDoc CRDT

File: `packages/shared/src/crdt/smart-folder-doc.ts`

Singleton CRDT doc per SD. Structure:

```
Y.Doc {
  "smartFolders": Y.Map<Y.Map<any>> {
    // Each key is a smart folder ID
    "{id}": Y.Map {
      "id": string,
      "name": string,
      "icon": string,
      "filter": string (JSON),
      "sort": string (JSON),
      "created": number,
      "modified": number,
      "deleted": boolean,
      "itemPositions": string (JSON: Record<itemId, positionString>)
    }
  }
}
```

Note: `itemPositions` stores manual ordering for smart folder results. Uses fractional indexing strings (same as task listPosition). Stored as JSON in the Y.Map for CRDT sync.

Methods: createFolder, updateFolder, deleteFolder, getFolder, getAllFolders, updateItemPosition, getItemPositions, onChange.

**TDD (RED then GREEN):**

- [x] 🟩 Write tests for CRDT CRUD operations → verify FAIL (43 tests covering all operations)
- [x] 🟩 Write tests for item position operations → verify FAIL
- [x] 🟩 Write tests for CRDT merge (two instances concurrently) → verify FAIL
- [x] 🟩 Implement SmartFolderDoc → verify tests PASS
- [x] 🟩 Update plan

**Implementation notes:**

- `itemPositions` uses `Y.Map<string>` (not JSON string) for proper per-item CRDT merging during concurrent updates
- Follows ProjectsDoc pattern: singleton per SD, Y.Map<Y.Map<unknown>> structure, transact() for all mutations

### 1.3: Database Schema Migration (v25)

New tables:

- `smart_folders` (id TEXT PK, sd_id TEXT, name TEXT, icon TEXT, filter_json TEXT, sort_json TEXT, created INTEGER, modified INTEGER, deleted INTEGER DEFAULT 0)
- `smart_folder_sync_state` (sd_id TEXT PK, vector_clock TEXT, document_state BLOB, updated_at INTEGER)
- `smart_folder_item_positions` (smart_folder_id TEXT, item_id TEXT, item_type TEXT, position TEXT, PRIMARY KEY(smart_folder_id, item_id)) - SQLite cache of CRDT positions

Schema changes:

- Add `list_position TEXT` column to `notes` table (cache for NoteDoc CRDT listPosition - field already exists in NoteDoc metadata, just not cached for regular notes)

Indexes:

- `smart_folders(sd_id)` for listing by SD
- `smart_folder_item_positions(smart_folder_id)` for position queries

**TDD (RED then GREEN):**

- [x] 🟩 Write migration test (v24 → v25) → verify FAIL (10 tests)
- [x] 🟩 Implement schema migration → verify tests PASS
- [x] 🟩 Grep for and update all test mocks/fixtures for schema changes (updated test-utils.ts createTestNote, verified all 225 test suites pass)
- [x] 🟩 Update plan

**Implementation notes:**

- Schema version bumped 24→25
- Added 3 tables: smart_folders, smart_folder_sync_state, smart_folder_item_positions
- Added list_position TEXT column to notes table
- Updated note-repository.ts upsert/map for listPosition
- Changed composite PK test from expecting throw to verifying INSERT OR REPLACE behavior

### 1.4: Smart Folder Storage Manager

File: `packages/shared/src/storage/smart-folder-storage.ts`

Following ProjectsStorage pattern:

- Load/save CRDT doc from `{SD}/virtual-folders/logs/` and `snapshots/`
- Activity log entries: `virtual-folder|0|{seq}`
- Vector clock tracking
- Snapshot creation and exponential decay cleanup

**TDD (RED then GREEN):**

- [x] 🟩 Write storage integration tests → verify FAIL (13 tests: load, cache, save, sequence continuation, finalize)
- [x] 🟩 Implement SmartFolderStorage → verify tests PASS
- [x] 🟩 Integrate into AppendLogManager (write/load/snapshot/vectorClock methods, shutdown)
- [x] 🟩 Create SmartFolderSyncStateRepository for desktop
- [x] 🟩 Wire into database.ts and index.ts
- [x] 🟩 Update all AppendLogManagerDb mocks (3 test files)
- [x] 🟩 Update plan

**Implementation notes:**

- SmartFolderStorage follows ProjectsStorage pattern exactly
- Paths: `{SD}/virtual-folders/logs/` and `{SD}/virtual-folders/snapshots/`
- Added SmartFolderSyncStateDb to AppendLogManagerDb interface
- Created SmartFolderSyncStateRepository for desktop SQLite

### 1.5: ADR Updates

- Update `ADR/storage/format-design.md` - add virtual-folders storage path
- Update `ADR/storage/yjs-sync-architecture.md` - add `virtual-folder|0|{seq}` activity type
- Update `ADR/task-crdt-structure.md` - document that `listPosition` is now used for regular notes too, not just tasks
- Add smart folder CRDT structure documentation

- [x] 🟩 Update ADR/storage/format-design.md - added virtual-folders/ directory to SD structure
- [x] 🟩 Update ADR/storage/yjs-sync-architecture.md - added virtual-folder activity type
- [x] 🟩 Update ADR/task-crdt-structure.md - documented listPosition for regular notes
- [x] 🟩 Update plan

---

## Phase 2: Query Engine

Merged from original Phases 2+3. Builds the full SQL query generator (filter + sort + manual positions) as a single cohesive unit.

### 2.1: SQL Filter Builder

File: `packages/shared/src/filters/sql-filter-builder.ts`

Translates FilterConfig into SQL WHERE clauses + JOINs. **All queries use parameterized values (?) exclusively - never interpolate user data into SQL strings.**

Must handle:

- Item type filtering (notes only, tasks only, both - UNION query)
- Folder scope (specific folders with/without subfolder tree traversal)
- Tag filtering (include/exclude via note_tags JOIN)
- Text search (FTS5 JOIN for full-text)
- Date range filters (created/modified)
- Task-specific filters (project, state, terminal, type, priority range, relationship counts, colors)
- AND/OR combination mode
- Excluded: deleted items (always filtered out unless specifically in recently-deleted)

Output: `{ sql: string, params: any[], joins: string[] }`

**TDD (RED then GREEN):**

- [x] 🟩 Write tests for each filter type in isolation → verify FAIL (39 tests)
- [x] 🟩 Write tests for combined filters (AND mode) → verify FAIL
- [x] 🟩 Write tests for combined filters (OR mode) → verify FAIL
- [x] 🟩 Write tests for edge cases (empty filter, null arrays, no results) → verify FAIL
- [x] 🟩 Implement SQL filter builder → verify tests PASS
- [x] 🟩 Update plan

**Implementation notes:**

- FilterResult returns `{ where, params, joins, cte, itemTypes }`
- Mandatory conditions (deleted=0, folder scope) always use AND; user conditions use combineMode
- CTE used for recursive subfolder traversal
- FTS5 join for text search
- All task-specific filters support parameterized queries

### 2.2: SQL Sort Builder

File: `packages/shared/src/filters/sql-sort-builder.ts`

Translates SortConfig into SQL ORDER BY clauses. Must handle:

- All sort fields: title, created, modified, state, priority, type, project, manual
- Primary + secondary sort with independent directions
- Pinned items always first (regardless of sort field)
- Manual sort: ORDER BY list_position (real folders) or smart_folder_item_positions.position (smart folders)
- Context parameter to distinguish real folder vs smart folder (affects manual sort JOIN)

Output: `{ orderBy: string, joins: string[] }` (joins needed for manual sort position table)

**TDD (RED then GREEN):**

- [x] 🟩 Write tests for each sort field → verify FAIL (18 tests)
- [x] 🟩 Write tests for manual sort (real folder context) → verify FAIL
- [x] 🟩 Write tests for manual sort (smart folder context) → verify FAIL
- [x] 🟩 Write tests for pinned-first behavior → verify FAIL
- [x] 🟩 Write tests for secondary sort → verify FAIL
- [x] 🟩 Implement SQL sort builder → verify tests PASS
- [x] 🟩 Update plan

**Implementation notes:**

- SortResult returns `{ orderBy, joins, params }`
- Always pinned first, then primary sort, then optional secondary
- Manual sort uses `n.list_position` for real folders, `sfip.position` with LEFT JOIN for smart folders
- NULLS LAST for manual sort; title sort uses COLLATE NOCASE

### 2.3: Unified Query Builder

File: `packages/shared/src/filters/query-builder.ts`

Composes filter + sort builders into complete SQL queries:

- `buildSmartFolderQuery(smartFolderId, filterConfig, sortConfig, limit?)` → `{ sql, params }`
- `buildFolderViewQuery(folderId, sortConfig, viewFilter?, limit?)` → `{ sql, params }`
- Handles the UNION of notes + tasks when both item types are included
- Manages JOIN deduplication between filter and sort

**TDD (RED then GREEN):**

- [x] 🟩 Write unit tests for query composition → verify FAIL (28 tests)
- [x] 🟩 Implement unified query builder → verify tests PASS
- [x] 🟩 Add filters/index.ts barrel export
- [x] 🟩 Update plan

**Implementation notes:**

- `buildSmartFolderQuery()` and `buildFolderViewQuery()` compose filter + sort into complete SQL
- Notes-only: LEFT JOIN tasks to exclude task-notes; Tasks-only: INNER JOIN notes
- Both: UNION ALL wrapped in subquery with outer ORDER BY
- Unified column list with `item_type` discriminator and NULL placeholders for type-specific columns
- Proper CTE param splitting for subfolder traversal in UNION queries
- Pagination support (LIMIT/OFFSET) with params at end

### 2.4: Manual Position Management

File: `packages/shared/src/filters/position-manager.ts`

Uses `fractional-indexing` library (already a dependency).

For real folders:

- Updates `listPosition` in NoteDoc metadata (already syncs via CRDT)
- For tasks: uses existing `listPosition` field
- For notes: populates `listPosition` in NoteDoc metadata (field exists but unused for notes)
- New items get position before current first item (top of list)

For smart folders:

- Updates `itemPositions` in SmartFolderDoc CRDT
- Orphaned positions (items no longer matching filter) cleaned up lazily on query execution
- New matching items without a position get assigned position at top

**TDD (RED then GREEN):**

- [x] 🟩 Write tests for position assignment (new item at top) → verify FAIL (17 tests)
- [x] 🟩 Write tests for position update (drag-reorder between items) → verify FAIL
- [x] 🟩 Write tests for orphan detection and cleanup → verify FAIL
- [x] 🟩 Implement position manager → verify tests PASS
- [x] 🟩 Update jest.config.js for fractional-indexing ESM + pnpm compatibility
- [x] 🟩 Update plan

**Implementation notes:**

- Pure utility functions wrapping `fractional-indexing` library (`generateKeyBetween`, `generateNKeysBetween`)
- `assignNewItemPositions()` assigns positions before existing minimum (new items at top)
- `detectOrphanedPositions()` returns IDs of items no longer in result set
- No NoteDoc metadata changes needed - position manager is purely computational
- Updated shared jest.config.js: added `.pnpm` to transformIgnorePatterns and `.js` transform for ESM packages

### 2.5: Debug Tool

File: `tools/smart-folder-debug.cjs`

Interactive tool for testing the query engine before UI exists:

- Accept FilterConfig as JSON input
- Display generated SQL query and parameters
- Execute against the database
- Print matching results with item type, title, folder, sort position

**TDD:**

- [x] 🟩 Implement debug tool (CLI-based, no automated tests needed for dev tool)
- [x] 🟩 Update plan

**Implementation notes:**

- `tools/smart-folder-debug.cjs` - accepts FilterConfig/SortConfig as JSON, generates SQL, optionally executes against database
- Supports both smart folder queries and folder view queries
- Requires shared package to be built (`pnpm --filter @notecove/shared build`)

---

## Phase 3: Repository + IPC

### 3.1: Smart Folder Repository

File: `packages/desktop/src/main/database/smart-folder-repository.ts` (or shared, following existing pattern)

CRUD operations backed by SmartFolderDoc CRDT + SQLite cache:

- createSmartFolder(sdId, name, icon, filter, sort) → SmartFolder
- updateSmartFolder(id, updates) → SmartFolder
- deleteSmartFolder(id) → void
- getSmartFolder(id) → SmartFolder | null
- getSmartFolders(sdId) → SmartFolder[]
- getSmartFolderCount(id) → number (for sidebar badge - count of matching items)
- executeQuery(id, limit?) → (NoteCache | TaskCache)[] (delegates to query builder)
- updateItemPosition(smartFolderId, itemId, newPosition) → void
- Duplicate smart folder (copy with " (copy)" suffix)

**TDD (RED then GREEN):**

- [x] 🟩 Write tests for all CRUD operations → verify FAIL (9 tests)
- [x] 🟩 Write tests for query execution → verify FAIL (2 tests)
- [x] 🟩 Write tests for item count → verify FAIL (2 tests)
- [x] 🟩 Write tests for position updates → verify FAIL (3 tests)
- [x] 🟩 Implement SQLite cache repository with executeQuery + getQueryCount → verify tests PASS
- [x] 🟩 Fix CLI jest.config.cjs for fractional-indexing ESM re-export from shared
- [x] 🟩 Wire SmartFolderRepository into database.ts (getSmartFolderRepository accessor)
- [x] 🟩 Export smart folder types (FilterConfig, SortConfig, SmartFolder) from @notecove/shared
- [x] 🟩 Update plan

**Implementation notes (3.1):**

- SQLite cache repository at `packages/desktop/src/main/database/smart-folder-repository.ts`
- Uses `SmartFolderCRDTData` interface for sync (avoids importing shared types that don't resolve from desktop)
- `executeQuery()` and `getQueryCount()` take pre-built SQL (query builder runs in handler layer)
- Duplication handled at IPC handler layer (3.2), not repository
- Added smart-folder-types.ts exports to shared/src/types.ts re-export chain
- Fixed CLI jest config: added `.pnpm` and `fractional-indexing` to transformIgnorePatterns

### 3.2: IPC Handlers

File: `packages/desktop/src/main/ipc/handlers/smart-folder-handlers.ts`

New IPC channels:

- `smart-folder:list` (sdId) → SmartFolderCache[]
- `smart-folder:get` (id) → SmartFolderCache | null
- `smart-folder:create` (sdId, name, icon, filter, sort) → SmartFolder
- `smart-folder:update` (id, sdId, updates) → void
- `smart-folder:delete` (id, sdId) → void
- `smart-folder:query` (id, limit?) → Record<string, unknown>[]
- `smart-folder:count` (id) → number
- `smart-folder:update-position` (smartFolderId, sdId, itemId, itemType, position) → void
- `smart-folder:duplicate` (id, sdId) → SmartFolder

Also updated:

- `packages/desktop/src/preload/api/smart-folder-api.ts` - new preload API
- `packages/desktop/src/preload/index.ts` - registered smartFolderApi
- `packages/desktop/src/renderer/src/types/electron/smart-folder-types.ts` - type definitions
- `packages/desktop/src/renderer/src/types/electron/index.ts` - exports
- `packages/desktop/src/renderer/src/types/electron.d.ts` - Window interface
- `packages/desktop/src/renderer/src/api/browser-stub.ts` - browser stub
- `packages/desktop/src/renderer/src/api/web-client.ts` - web client stub
- `packages/desktop/src/main/ipc/handlers/index.ts` - handler registration

**TDD (RED then GREEN):**

- [x] 🟩 Write IPC handler tests (17 tests) → verify FAIL
- [x] 🟩 Implement handlers → verify tests PASS
- [x] 🟩 Add to preload API and type declarations
- [x] 🟩 Update browser-stub.ts and web-client.ts for smartFolder property
- [x] 🟩 Register handlers in IPCHandlers class
- [x] 🟩 Update plan

**Implementation notes (3.2):**

- Handlers load SmartFolderDoc from storageManager, perform CRDT operations, save back, sync to SQLite cache
- Query/count handlers parse filterJson/sortJson from cache, build SQL via buildSmartFolderQuery, execute via repository
- All write operations broadcast `smart-folder:updated` event for reactive UI
- SmartFolderDoc mocked in tests (jest.mock replacing constructor) to avoid needing real Yjs

### 3.3: Activity Logging + Sync Integration

- Register `virtual-folder` activity type in activity log scanner
- Load SmartFolderDoc on app startup (like ProjectsDoc, FolderTreeDoc)
- Load on SD registration
- Poll for cross-instance changes at standard interval
- On CRDT change: update SQLite cache (smart_folders table + smart_folder_item_positions)
- Emit `smart-folder:updated` event for reactive UI updates

**TDD (RED then GREEN):**

- [x] 🟩 Write SmartFolderManager tests (14 tests) → verify FAIL
- [x] 🟩 Implement SmartFolderManager → verify tests PASS
- [x] 🟩 Add `virtual-folder` to ItemType/ActivityItemType in shared
- [x] 🟩 Wire SmartFolderManager into CRDTManagerImpl (load, reload, get, sync, destroy)
- [x] 🟩 Add `virtual-folder` case to checkCRDTLogExists
- [x] 🟩 Add `virtual-folder` case to sd-watcher-callbacks reloadItem
- [x] 🟩 Add startup loading in index.ts (app init + SD registration)
- [x] 🟩 Refactor IPC handlers to use CRDTManager singleton instead of temporary docs
- [x] 🟩 Update handler tests (17 tests) for new CRDTManager pattern
- [x] 🟩 Update test-utils.ts mock CRDTManager + mock Database with smart folder methods
- [x] 🟩 Export SmartFolderManager from crdt/index.ts
- [x] 🟩 Update plan

**Implementation notes (3.3):**

- SmartFolderManager at `packages/desktop/src/main/crdt/smart-folder-manager.ts` follows FolderTreeManager pattern
- Singleton SmartFolderDoc per SD, cached in memory, with update listener for disk persistence + activity logging
- Activity type: `virtual-folder|0|{seq}` (singleton marker '0')
- Cross-instance sync: sd-watcher-callbacks reloadItem handles `virtual-folder` type, calls `crdtManager.reloadSmartFolders(sdId)`, broadcasts `smart-folder:updated`
- IPC handlers refactored to use `crdtManager.loadSmartFolderDoc(sdId)` instead of creating temporary docs
- SmartFolderManager automatically syncs CRDT state to SQLite cache on load/reload/update

### 3.4: Navigation Routing

Extend FolderPanel and NotesListPanel to handle `smart-folder:{id}` pattern:

- `isSmartFolder(folderId)` helper (like `isRecentlyDeletedFolder`)
- `getSmartFolderId(folderId)` to extract ID from pattern
- `getSmartFolderFolderId(smartFolderId)` to construct the pattern
- Constants: `SMART_FOLDER_PREFIX = 'smart-folder:'`

When `smart-folder:{id}` is selected:

- NotesListPanel fetches data via `smart-folder:query` IPC instead of `note:list`
- Header shows smart folder name
- Sort/filter controls reflect the smart folder's config (read-only or editable)

**TDD (RED then GREEN):**

- [x] 🟩 Write tests for smart folder ID helpers (10 tests) → verify FAIL
- [x] 🟩 Implement SMART_FOLDER_PREFIX, isSmartFolderId, getSmartFolderId, toSmartFolderFolderId in shared → verify tests PASS
- [x] 🟩 Add isSmartFolder helper to NotesListPanelUtils.ts
- [x] 🟩 Update plan

**Implementation notes (3.4):**

- Navigation helpers in `packages/shared/src/types/smart-folder-types.ts` (cross-package)
- `isSmartFolder()` renderer helper in `NotesListPanelUtils.ts` alongside existing `isRecentlyDeletedFolder`, `isAllNotesFolder`
- Data fetching routing deferred to Phase 4 (requires UI components to integrate with)

---

## Phase 4: Desktop UI - Smart Folders

### 4.1: Smart Folders Sidebar Section

File: `packages/desktop/src/renderer/src/components/SmartFolderPanel/SmartFolderPanel.tsx`

Collapsible section below folder tree in LeftSidebar:

- Header: "Smart Folders" with + create button
- Lists all smart folders with icon and name
- Click selects and navigates to `smart-folder:{id}`
- Selected state visual indicator
- Context menu: Edit, Duplicate, Delete (with confirmation)
- Collapse state persisted in local storage
- Empty state: subtle "No smart folders yet" message

**TDD (RED then GREEN):**

- [x] 🟩 Write component tests (render, select, context menu) → verify FAIL
- [x] 🟩 Implement SmartFolderPanel → verify tests PASS
- [x] 🟩 Integrate into LeftSidebar
- [x] 🟩 Update plan

**Implementation notes (4.1):**

- SmartFolderPanel at `packages/desktop/src/renderer/src/components/SmartFolderPanel/SmartFolderPanel.tsx`
- Collapsible section in LeftSidebar with create button, context menu (edit, duplicate, delete)
- Uses `smart-folder:{id}` navigation pattern

### 4.2: useSmartFolders Hook

File: `packages/desktop/src/renderer/src/hooks/useSmartFolders.ts`

- Fetches smart folders for current SD via IPC
- Subscribes to `smart-folder:updated` events for live updates
- Provides loading/error states
- Returns smart folders sorted by name

**TDD (RED then GREEN):**

- [x] 🟩 Write hook tests → verify FAIL
- [x] 🟩 Implement hook → verify tests PASS
- [x] 🟩 Update plan

### 4.3: Smart Folder Create/Edit Dialog

File: `packages/desktop/src/renderer/src/components/SmartFolderDialog/SmartFolderDialog.tsx`

- Name input + icon picker (grid of available icons)
- Tabbed interface: Filter | Sort
- Filter tab: FilterBuilder component
- Sort tab: SortBuilder component
- Save / Cancel buttons
- Edit mode: pre-fills existing smart folder config
- Validation: name required, at least one item type selected

**TDD (RED then GREEN):**

- [x] 🟩 Write component tests (create mode, edit mode, validation) → verify FAIL
- [x] 🟩 Implement dialog → verify tests PASS
- [x] 🟩 Update plan

### 4.4: FilterBuilder Component

File: `packages/desktop/src/renderer/src/components/SmartFolderDialog/FilterBuilder.tsx`

UI sections:

- **Item types**: Checkboxes for Notes / Tasks
- **Folder scope**: "All folders" or specific folder picker with subfolder toggle
- **Tags**: Include/exclude tag picker (reuse existing TagPanel patterns with tri-state chips)
- **Text search**: Free text input
- **Date filters**: Created after/before, Modified after/before (date pickers)
- **Task filters** (shown when Tasks is checked):
  - Project multi-select
  - State multi-select (from project configs)
  - Terminal state toggle (Active/Completed/All)
  - Priority range (min/max dropdowns 1-5)
  - Type multi-select
  - Blocker status (Any/Not blocked/Has blockers)
  - Color multi-select
- **Combine mode**: AND / OR radio buttons

**TDD (RED then GREEN):**

- [x] 🟩 Write component tests for each filter section → verify FAIL
- [x] 🟩 Implement FilterBuilder → verify tests PASS
- [x] 🟩 Update plan

**Implementation notes (4.4):**

- Tag filter section uses extracted TagChips component (tri-state: neutral → include → exclude → neutral)
- Converts between `Record<string, 'include'|'exclude'>` UI state and `FilterConfig.tagFilter` format
- Tags loaded via `window.electronAPI.tag.getAll()`

### 4.5: SortBuilder Component

File: `packages/desktop/src/renderer/src/components/SmartFolderDialog/SortBuilder.tsx`

- Primary sort: field dropdown + direction toggle
- Secondary sort: field dropdown + direction toggle (optional, "None" option)
- "Manual" sort option (allows drag-reorder in results)

**TDD (RED then GREEN):**

- [x] 🟩 Write component tests → verify FAIL
- [x] 🟩 Implement SortBuilder → verify tests PASS
- [x] 🟩 Update plan

### 4.6: Smart Folder Results Integration

Extend NotesListPanel to handle smart folder results:

- When selected folder is `smart-folder:{id}`:
  - Fetch results via `smart-folder:query` IPC
  - Show smart folder name in header with edit button
  - Enable drag-reorder when sort is "manual"
  - Show empty state when no results match
  - Show result count in header
- Edit button opens SmartFolderDialog in edit mode
- Delete from results header context menu

**TDD (RED then GREEN):**

- [x] 🟩 Write integration tests for results display → verify FAIL
- [x] 🟩 Write tests for manual reorder in smart folder → verify FAIL
- [x] 🟩 Write tests for empty state → verify FAIL
- [x] 🟩 Implement results integration → verify tests PASS
- [x] 🟩 Update plan

**Implementation notes (4.6):**

- Smart folder results displayed in NotesListPanel with DraggableSmartFolderItem components
- Custom SmartFolderItemDragLayer for clean drag preview (uses getEmptyImage() pattern)
- FTS text search fixed: query-builder restructures FROM clause to put notes_fts first when ftsRequired
- Tag filtering works with parameterized include/exclude tag IDs
- Optimistic reorder state with reorderInProgress ref to prevent premature reset

### 4.7: E2E Tests

File: `packages/desktop/e2e/smart-folders.spec.ts`

- [x] 🟩 E2E: Create a smart folder → verify appears in sidebar
- [x] 🟩 E2E: Smart folder shows filtered results
- [x] 🟩 E2E: Edit a smart folder filter → results update
- [x] 🟩 E2E: Delete a smart folder → removed from sidebar
- [x] 🟩 E2E: Duplicate a smart folder
- [x] 🟩 E2E: Manual reorder in smart folder results
- [x] 🟩 E2E: Text search filter returns matching results (notes-only and mixed)
- [x] 🟩 E2E: Tag filter includes matching notes
- [x] 🟩 Update plan

**Implementation notes (4.7):**

- 8 E2E tests all passing
- Includes API-level verification via smartFolder.query() for text search tests
- Tag filter test creates tag via editor (#e2etesttag), then creates smart folder with tag filter

---

## Phase 5: Desktop UI - Folder View Sort/Filter

### 5.1: Sort/Filter Controls in Folder View Header

Update NotesListPanelHeader or create FolderViewControls component:

Sort dropdown options:

- Modified (newest first) - default
- Modified (oldest first)
- Created (newest first)
- Created (oldest first)
- Title (A-Z)
- Title (Z-A)
- Priority (high first)
- Priority (low first)
- Manual

Filter dropdown (extends existing ViewFilter):

- All items
- Notes only
- Tasks only

Controls appear in the folder view header, replacing or augmenting current filter UI.

**TDD (RED then GREEN):**

- [x] 🟩 Write component tests for sort dropdown in header (6 tests) → verify FAIL
- [x] 🟩 Add SortOption type and SORT_OPTION_LABELS to NotesListPanelUtils.ts
- [x] 🟩 Add sort dropdown to NotesListPanelHeader
- [x] 🟩 Add sort state and sorting logic to useNotesListFiltering hook
- [x] 🟩 Remove hardcoded sort from useNotesData.ts
- [x] 🟩 Write hook-level sort tests (7 tests) and integration tests (3 tests) → verify PASS
- [x] 🟩 Update plan

**Implementation notes (5.1):**

- Sort dropdown placed next to date filter in a flex row
- 7 sort options: modified-desc (default), modified-asc, created-desc, created-asc, title-asc, title-desc, manual
- Sorting always applies pinned-first, then by selected field
- Title sort uses locale-aware `localeCompare` with case-insensitive comparison
- Manual sort uses `listPosition` (fractional index strings) for ordering

### 5.2: Manual Drag-Reorder in Folder Views

When sort is "Manual":

- Enable drag-and-drop reordering of items in the list
- Use react-dnd (already used for Kanban)
- Persist position:
  - Notes: update `listPosition` in NoteDoc metadata via `note:updateListPosition` IPC
  - Tasks: update `listPosition` in NoteDoc metadata via existing `task:update` IPC
- New items appear at top (position generated before current first item)
- Visual drag handle indicator

**TDD (RED then GREEN):**

- [x] 🟩 Add `note:updateListPosition` IPC handler to note-edit-handlers.ts
- [x] 🟩 Add `updateListPosition` to preload API, type definitions, browser-stub, web-client
- [x] 🟩 Add `listPosition` field to renderer Note type
- [x] 🟩 Implement sort-by-listPosition in useNotesListFiltering for 'manual' sort option
- [x] 🟩 Add drag-drop reorder to DraggableNoteItem (bidirectional drag + drop zone)
- [x] 🟩 Add drag-drop reorder to DraggableTaskCard (bidirectional drag + drop zone)
- [x] 🟩 Wire reorder handler in NotesListPanel (compute fractional index, call IPC)
- [x] 🟩 Write drag-reorder tests (10 DraggableNoteItem + 5 DraggableTaskCard) → verify PASS
- [x] 🟩 Update plan

**Implementation notes (5.2 drag-drop UI):**

- DraggableNoteItem: dual drag sources — `NOTE_REORDER` (handle-only, manual sort) and `NOTE` (whole item, folder-move)
- DraggableTaskCard: same pattern with `TASK_REORDER` and `TASK` types
- Drag handle (DragIndicatorIcon) only visible when `isManualSort` is true
- Drop indicator: blue 2px border-top on hover target
- Optimistic reorder state in NotesListPanel (reorderedNotes/reorderedTasks) with 500ms lock to prevent reset during IPC round-trip
- Notes persist via `note.updateListPosition(id, position)`, tasks via `task.update(id, { listPosition })`
- `task.update` mock added to test-utils.tsx

### 5.3: Per-Folder Preference Persistence

Store sort/filter preference per folder via appState:

- Key: `folder-prefs:{folderId}`
- Value: `{ sortOption, viewFilter, dateFilter }`
- Load on folder selection, apply to controls
- Default: modified-desc, all items, any time
- Smart folder preferences stored in smart folder config itself (not appState)

**TDD (RED then GREEN):**

- [x] 🟩 Write preference persistence tests (3 tests) → verify FAIL
- [x] 🟩 Implement persistence in useNotesListFiltering → verify tests PASS
- [x] 🟩 Wrapped setters save to appState on change
- [x] 🟩 Load preferences when selectedFolderId changes
- [x] 🟩 Reset to defaults when no saved prefs for folder
- [x] 🟩 Update plan

### 5.4: E2E Tests

- [x] 🟩 E2E: Change sort in folder view → items reorder (title sort test)
- [x] 🟩 E2E: Filter to notes only → tasks hidden (view filter test)
- [x] 🟩 E2E: Preference persists across folder navigation
- [x] 🟩 Added data-testid attributes to sort and date filter selects
- [x] 🟩 Update plan

**Note:** Manual drag-reorder E2E deferred — Playwright + react-dnd HTML5Backend drag simulation is unreliable in headless mode. The unit tests in DraggableNoteItem.test.tsx and DraggableTaskCard.test.tsx cover the component behavior.

---

## Phase 6: CLI Commands

### 6.1: Backend Endpoints

Add HTTP endpoints to CLI server (`packages/desktop/src/main/cli-server/`):

- GET `/api/smart-folders?sdId=` → list smart folders
- GET `/api/smart-folders/:id` → get smart folder
- POST `/api/smart-folders` → create smart folder
- PATCH `/api/smart-folders/:id` → update smart folder
- DELETE `/api/smart-folders/:id` → delete smart folder
- GET `/api/smart-folders/:id/query?limit=` → execute query

### 6.2: API Client Extensions

Add smart folder methods to `packages/cli/src/client/api-client.ts`:

- listSmartFolders(sdId)
- getSmartFolder(id)
- createSmartFolder(params)
- updateSmartFolder(id, updates)
- deleteSmartFolder(id)
- querySmartFolder(id, limit?)

### 6.3: CLI Commands

New subcommand group: `notecove smart-folder`

- `notecove smart-folder list` - list all smart folders with item counts
- `notecove smart-folder show <id>` - show smart folder details (name, filter config, sort config)
- `notecove smart-folder create <name> [options]` - create smart folder
  - `--icon <icon>` - icon name
  - `--item-types <types>` - comma-separated: notes,tasks
  - `--folder <id>` - scope to folder (repeatable)
  - `--include-subfolders` - include subfolders
  - `--text <search>` - text search
  - `--sort <field>` - sort field
  - `--sort-dir <dir>` - sort direction
  - `--filter-json <json>` - full FilterConfig as JSON (advanced)
- `notecove smart-folder query <id> [--limit <n>]` - execute and display results
- `notecove smart-folder delete <id>` - delete (with confirmation)

**TDD (RED then GREEN):**

- [ ] 🟥 Write endpoint tests → verify FAIL
- [ ] 🟥 Write API client tests → verify FAIL
- [ ] 🟥 Write CLI command output tests → verify FAIL
- [ ] 🟥 Implement endpoints → verify tests PASS
- [ ] 🟥 Implement API client → verify tests PASS
- [ ] 🟥 Implement CLI commands → verify tests PASS
- [ ] 🟥 Update plan

---

## Phase 7: iOS Support (Later Sub-Phase)

Deferred until Phase 7 of the main task-tracking plan (iOS) is further along.

### 7.1: Bridge Extensions

- Add smart folder methods to iOS bridge

### 7.2: Swift Models

- SmartFolder, FilterConfig, SortConfig structs

### 7.3: Smart Folder List View

- SwiftUI list with create button, navigation to results

### 7.4: Smart Folder Editor View

- Form-based filter and sort configuration

### 7.5: XCTest UI Tests

- [ ] 🟥 Detailed breakdown when this phase begins
- [ ] 🟥 Update plan

---

## Phase 8: Website Documentation

- [ ] 🟥 Create/update feature page for Smart Folders in `website/features/`
- [ ] 🟥 Document: what are smart folders, how to create them, filter options, sort options, manual ordering
- [ ] 🟥 Update desktop feature list to include Smart Folders
- [ ] 🟥 Note iOS as "coming soon" for Smart Folders
- [ ] 🟥 Build and verify: `pnpm --filter @notecove/website build`
- [ ] 🟥 Update plan

---

## Dependencies

```
Phase 1 (Foundation)
    ↓
Phase 2 (Query Engine)
    ↓
Phase 3 (Repository + IPC)
    ↓
Phase 4 (Desktop Smart Folders) ──────┐
    ↓                                 │
Phase 5 (Folder View Sort/Filter)     │
                                      │
Phase 6 (CLI) ← Phase 3              │
                                      │
Phase 7 (iOS) ← Phase 3              │
                                      │
Phase 8 (Website) ← Phase 4 + 5 ─────┘
```

---

## Design Compliance

| Document                                     | Status       | Notes                                                      |
| -------------------------------------------- | ------------ | ---------------------------------------------------------- |
| ADR/storage/format-design.md                 | ✓            | `{SD}/virtual-folders/` with log/snapshot pattern          |
| ADR/storage/Storage_Implementation_Tenets.md | ✓            | Base32 IDs, single-writer, activity logs, UI reads DB only |
| ADR/storage/yjs-sync-architecture.md         | ✓            | `virtual-folder\|0\|{seq}` activity entry, polling sync    |
| ADR/task-crdt-structure.md                   | Needs update | Document listPosition for regular notes                    |
| ADR/testing/README.md                        | ✓            | Unit + E2E + multi-instance strategies                     |

---

## Risk Assessment

| Risk                                       | Likelihood       | Impact   | Mitigation                                                   |
| ------------------------------------------ | ---------------- | -------- | ------------------------------------------------------------ |
| SQL injection in filter builder            | Low (if careful) | Critical | Parameterized queries only, code review                      |
| Complex filter query performance           | Medium           | Medium   | Index key columns, EXPLAIN ANALYZE during testing, add LIMIT |
| CRDT bloat from itemPositions              | Low              | Low      | Positions are small strings, lazy orphan cleanup             |
| Fractional index fragmentation             | Low              | Low      | Library handles edge cases, can regenerate if needed         |
| Manual ordering conflicts (multi-instance) | Medium           | Low      | Fractional indexing is CRDT-friendly, convergent             |
| FilterConfig migration (version changes)   | Low              | Medium   | Version field + backward-compatible defaults                 |

---

## Deferred Items

- Calendar view - not this plan
- Stickers - not this plan
- Result count badges in sidebar - evaluate during Phase 4 (perf concern)

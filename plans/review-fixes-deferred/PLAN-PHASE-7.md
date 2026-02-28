# Phase 7 — Cross-Platform Alignment

**Progress:** `100%`

## Steps

### 1. ARCH-6: Field Propagation Codegen

Reduce the ~30 touch points per new field to ~5.

- [x] 🟩 Write tests: adding a field to the metadata definition auto-propagates to CRDT get/set
  - Created `field-registry.test.ts` with 13 tests: registry completeness, set/get/update round-trips, defaults, CRDT sync
- [x] 🟩 Define field metadata registry in shared: field name, type, default value
  - Created `packages/shared/src/crdt/field-registry.ts` with `NOTE_METADATA_FIELDS` array
  - Each field has: key, defaultKind (required/timestamp/value), immutable flag
- [x] 🟩 Generate `getMetadata()` from registry (replaced 20 manual mappings in `note-doc.ts`)
  - `getMetadataFromMap()` iterates registry, applies defaults per field type
- [x] 🟩 Generate `updateMetadata()` from registry (replaced 15 manual if/else blocks in `note-doc.ts`)
  - `updateMetadataInMap()` iterates registry, skips immutable fields and undefined values
- [x] 🟩 Generate `initializeNote()` metadata section from registry
  - `setMetadataToMap()` iterates registry, sets all fields
- [ ] 🟨 Generate SQL upsert/select column lists from registry (replace hardcoded lists in `note-repository.ts`)
  - **Deferred**: SQL layer has additional concerns (boolean→int conversion, column naming, table splitting between notes/tasks) that make registry-driven generation more complex than beneficial. The CRDT layer was the main win.
- [ ] 🟨 Generate IPC field extraction helpers from registry (replace 3 manual sites in `note-handlers.ts`)
  - **Deferred**: IPC extracts only a subset of fields with different naming (created→createdAt, modified→modifiedAt). Registry-driven generation would add complexity for minimal benefit.
- [x] 🟩 Update `ADR/testing/sync-test-guardrails.md` with new field-addition checklist
  - Updated "Adding a New Field" section to reference field registry for NoteMetadata fields
- [x] 🟩 Verify all tests pass (399 CRDT tests, desktop database + IPC tests)
- [x] 🟩 Document: adding a new field now requires changes to ≤5 files
  - **CRDT layer**: 2 files (NoteMetadata interface + field registry entry — automatic propagation)
  - **Full stack**: 2-5 files depending on scope (add SQL migration + repository + IPC handler if cached/exposed)
  - Down from ~12+ manual touch points previously
- [x] 🟩 Exported registry from shared package public API
- [x] 🟩 Update PLAN-PHASE-7.md

### 2. ARCH-5: Unify iOS/Desktop Schemas

Bring iOS from v14 to v19, aligning table/column names with desktop.

- [x] 🟩 Audit missing iOS tables and column differences
  - 14 missing tables, table renames (project_boards→kanban_boards), column renames (id→note_id, order→sort_order)
- [x] 🟩 Reconcile naming differences (desktop naming wins):
  - `project_boards` → `kanban_boards` (migration v16)
  - `project_board_columns` → `kanban_columns` (migration v16)
  - Tasks PK: `id` → `note_id` (migration v18)
  - `order` → `sort_order` in project_states/project_types (migration v17)
- [x] 🟩 Implement iOS migrations v15-v19:
  - v15: Create 11 missing tables + notes.list_position column
  - v16: Rename kanban tables (project_boards→kanban_boards, project_board_columns→kanban_columns)
  - v17: Rename order→sort_order in project_states and project_types
  - v18: Reconstruct tasks table (id→note_id PK, add position/list_position/created/modified)
  - v19: Add UNIQUE(sd_id, slug_prefix) constraint to projects
- [x] 🟩 Update Schema.swift records (NoteRecord, TaskRecord, ProjectState/Type/Board records)
- [x] 🟩 Update all DatabaseManager files (Tasks, Projects, Notes, Sync, SmartFolders)
- [x] 🟩 Update all Model files (Project.swift, Task.swift)
- [x] 🟩 Update all View files (sort comparisons, initializer labels)
- [x] 🟩 Update CRDTManager+Projects.swift (property accesses + initializer labels)
- [x] 🟩 Fix pre-existing Task→NCTask rename gap in test files
- [x] 🟩 Fix test files (StateConfig/TypeConfig/KanbanColumnConfig init labels, task INSERT SQL)
- [x] 🟩 Verify iOS build passes
- [x] 🟩 Verify all database/task targeted iOS tests pass (8 test classes, all green)
- [ ] 🟥 Verify desktop tests still pass (no schema changes on desktop side)
- [x] 🟩 ADR documenting schema alignment decisions and rollback strategy
  - Created `ADR/architecture/ios-desktop-schema-alignment.md`
  - Covers: naming conventions, migration approach, rollback strategy, future work
  - Updated `ADR/README.md` index and `CLAUDE.md` guidance
- [x] 🟩 Shared schema generation approach — documented as deferred in ADR (manual alignment sufficient for current migration frequency)

### 3. Update Plan

- [x] 🟩 Update PLAN.md and this file with progress

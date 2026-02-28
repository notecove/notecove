# Phase 7 — Cross-Platform Alignment

**Progress:** `50%`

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

Bring iOS from v14 to v26, using shared schema generation. **Highest-risk item — needs rollback strategy.**

- [ ] 🟥 Audit the 11 missing iOS tables and column differences (see QUESTIONS-1.md analysis)
- [ ] 🟥 Design shared schema generation approach:
  - Option A: Generate Swift migration code from TypeScript schema
  - Option B: Shared SQL files consumed by both platforms
  - Option C: TypeScript schema → JSON → Swift consumer
- [ ] 🟥 Write ADR documenting chosen approach
- [ ] 🟥 Reconcile naming differences — desktop naming wins (more users), so iOS renames:
  - `project_boards` → `kanban_boards`
  - `project_board_columns` → `kanban_columns`
  - Tasks PK: `id` → `note_id` (or document why they differ)
  - `order` → `sort_order` in project_states/project_types
- [ ] 🟥 Implement iOS migrations v15-v26 (add missing tables, fix column divergences)
- [ ] 🟥 Write migration tests with real-world iOS test data (not just empty databases)
- [ ] 🟥 Add rollback strategy: document what happens if migration fails mid-way (can user recover?)
- [ ] 🟥 Respect ADR sharding convention: single-char prefixes only
- [ ] 🟥 Verify iOS build + XCTests pass
- [ ] 🟥 Verify desktop tests still pass (no schema changes on desktop side)

### 3. Update Plan

- [x] 🟩 Update PLAN.md and this file with progress

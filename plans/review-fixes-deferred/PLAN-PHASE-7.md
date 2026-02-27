# Phase 7 — Cross-Platform Alignment

**Progress:** `0%`

## Steps

### 1. ARCH-6: Field Propagation Codegen

Reduce the ~30 touch points per new field to ~5.

- [ ] 🟥 Write tests: adding a field to the metadata definition auto-propagates to CRDT get/set
- [ ] 🟥 Define field metadata registry in shared: field name, type, default value, SQL column name, SQL type
- [ ] 🟥 Generate `getMetadata()` from registry (replace 20 manual mappings in `note-doc.ts:106-135`)
- [ ] 🟥 Generate `updateMetadata()` from registry (replace 20 manual if/else blocks in `note-doc.ts:156-224`)
- [ ] 🟥 Generate SQL upsert/select column lists from registry (replace hardcoded lists in `note-repository.ts`)
- [ ] 🟥 Generate IPC field extraction helpers from registry (replace 3 manual sites in `note-handlers.ts`)
- [ ] 🟥 Extend entity registry (`entity-registry.ts`) with field metadata
- [ ] 🟥 Update `ADR/testing/sync-test-guardrails.md` with new field-addition checklist
- [ ] 🟥 Verify all tests pass
- [ ] 🟥 Document: adding a new field now requires changes to X files (target: ≤5)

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

- [ ] 🟥 Update PLAN.md and this file with progress

# Phase 5 — iOS Consolidation

**Progress:** `0%`

## Steps

### 1. LOW-13: Rename Task Model → NCTask

- [ ] 🟥 Identify all Swift files referencing the `Task` struct/model (data model, not Swift concurrency)
- [ ] 🟥 Rename struct from `Task` to `NCTask` across all Swift files (only the struct itself conflicts with Swift's `Task`; `TaskCache`, `TaskInfo`, etc. don't shadow anything and keep their names)
- [ ] 🟥 Replace all `_Concurrency.Task` (120+ instances) with plain `Task`
- [ ] 🟥 Verify iOS build + XCTests pass

### 2. ARCH-4: Decompose DatabaseManager.swift

- [ ] 🟥 Audit existing XCTest coverage for DatabaseManager — write tests for any uncovered CRUD methods before extracting
- [ ] 🟥 Extract `DatabaseManager+Migrations.swift` — all 14 migration functions
- [ ] 🟥 Extract `DatabaseManager+Notes.swift` — note CRUD operations
- [ ] 🟥 Extract `DatabaseManager+Tasks.swift` — task CRUD operations
- [ ] 🟥 Extract `DatabaseManager+Folders.swift` — folder CRUD operations
- [ ] 🟥 Extract `DatabaseManager+Projects.swift` — project/board CRUD operations
- [ ] 🟥 Extract `DatabaseManager+Sync.swift` — sync state operations
- [ ] 🟥 Verify iOS build + XCTests pass

### 3. MED-10: CRDTManager+Tasks Boilerplate Reduction

- [ ] 🟥 Identify the repeated pattern in 28 methods (1,491 lines)
- [ ] 🟥 Create generic helper: `withStorageDirectory<T>(sdId:operation:)` that handles guard-let sdURL, error handling
- [ ] 🟥 Refactor methods to use the generic helper
- [ ] 🟥 Verify iOS build + XCTests pass

### 4. MED-11: Consolidate Bridge Passthrough

- [ ] 🟥 Evaluate if bridge classes (TaskDataBridge, NoteDataBridge, etc.) can be replaced with direct CRDTManager calls
- [ ] 🟥 If bridges serve a purpose (testability, abstraction): reduce to protocol-based generic dispatch
- [ ] 🟥 If bridges are pure passthrough: remove and call CRDTManager directly from views
- [ ] 🟥 Verify iOS build + XCTests pass

### 5. Update Plan

- [ ] 🟥 Update PLAN.md and this file with progress

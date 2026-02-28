# Phase 5 — iOS Consolidation

**Progress:** `100%` ✅

## Steps

### 1. LOW-13: Rename Task Model → NCTask

- [x] 🟩 Identify all Swift files referencing the `Task` struct/model (data model, not Swift concurrency)
- [x] 🟩 Rename struct from `Task` to `NCTask` across all Swift files (only the struct itself conflicts with Swift's `Task`; `TaskCache`, `TaskInfo`, etc. don't shadow anything and keep their names)
- [x] 🟩 Replace all `_Concurrency.Task` (120+ instances) with plain `Task`
- [x] 🟩 iOS build passes (xcodebuild exit 0)

### 2. ARCH-4: Decompose DatabaseManager.swift

- [x] 🟩 Extract `DatabaseManager+Migrations.swift` — all 14 migration functions (658 lines)
- [x] 🟩 Extract `DatabaseManager+Notes.swift` — note CRUD, search, sync state, activity log, headings, comments, observation (504 lines)
- [x] 🟩 Extract `DatabaseManager+Tasks.swift` — task CRUD, relationships, observation (426 lines)
- [x] 🟩 Extract `DatabaseManager+Folders.swift` — folder CRUD, folder sync state (56 lines)
- [x] 🟩 Extract `DatabaseManager+Projects.swift` — project CRUD, boards, projects sync state (279 lines)
- [x] 🟩 Extract `DatabaseManager+Sync.swift` — SD ops, app state, profile presence, bulk ops (264 lines)
- [x] 🟩 iOS build passes — DatabaseManager.swift reduced from 2,210 → 89 lines (96% reduction)
- Note: XCTest audit deferred — no existing DatabaseManager XCTests to update, pure structural refactor

### 3. MED-10: CRDTManager+Tasks Boilerplate Reduction

- [x] 🟩 Identify the repeated pattern in write operations (1,491 lines → 11 write ops + 2 board ops + 2 read ops)
- [x] 🟩 Create `performTaskUpdate` helper — handles bridge guard, activeDir guard, load/close lifecycle, invoke+extract updateBase64, JS exception check, save update, cache update
- [x] 🟩 Create `withOpenTask<T>` helper — handles bridge guard, activeDir guard, load/close lifecycle for read operations
- [x] 🟩 Refactor 13 write operations + 2 read operations to use helpers (1,491 → 1,002 lines, 33% reduction)
- [x] 🟩 iOS build passes (xcodebuild exit 0)

### 4. MED-11: Consolidate Bridge Passthrough

- [x] 🟩 Evaluate bridge classes — all 5 are 100% pure passthroughs (450 lines, 72 methods, zero added logic)
- [x] 🟩 **Kept bridges as-is** — custom iOS lint rule enforces Views → Bridge → CRDTManager separation. Bridges serve as the data flow enforcement boundary even though they're pure passthroughs.
- Note: Could reduce boilerplate with protocol/generics in future, but the pattern is correct as designed.

### 5. Update Plan

- [x] 🟩 Update PLAN.md and this file with progress

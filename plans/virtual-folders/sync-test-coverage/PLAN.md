# Sync E2E Test Coverage Plan

**Overall Progress:** `42%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Answers to Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Design Compliance

- `ADR/testing/multi-instance.md` — All cross-instance tests follow two-app shared-SD pattern
- `ADR/testing/sloppy-sync.md` — Concurrent conflict tests use FileSyncSimulator
- `ADR/testing/e2e-playwright.md` — All tests are Playwright E2E
- `ADR/testing/crdt-inspection.md` — CRDT file validation where appropriate
- `ADR/storage/yjs-sync-architecture.md` — Activity log triggers sync between instances
- `ADR/storage/format-design.md` — iOS simulator follows storage format spec

**Audit (Phase 3 critique):**
- All cross-instance tests use `test.describe.serial` per ADR/testing/multi-instance.md ✓
- Each instance gets unique `INSTANCE_ID` env var ✓
- Cleanup uses `rm` with `{ recursive: true, force: true }` on all temp dirs ✓
- FileSyncSimulator tests call `barrier()` before every assertion per ADR/testing/sloppy-sync.md ✓
- iOS simulator follows storage format spec from ADR/storage/format-design.md ✓
- No violations found.

## Key Decisions

- **Every field tested individually** (user has seen fields sync inconsistently)
- **Tests are E2E from UI** — verify sidebar/list/editor update live, not just DB cache
- **Direct shared-SD** for CRUD correctness tests (fast)
- **FileSyncSimulator** for concurrent conflict tests (deterministic)
- **Skip folder restoration** (no hard delete for folders, no restore API)
- **iOS smart folder simulator** needed as prerequisite

## Plan Critique (Phase 3)

### File Naming Fix
Original plan used `-comprehensive` suffixes (e.g., `folder-sync-comprehensive.spec.ts`). This doesn't match codebase conventions. Corrected approach:
- **Extend existing files** where they already have partial coverage: `folder-sync.spec.ts`, `note-sync.spec.ts`, `task-sync.spec.ts`
- **Extend existing iOS files**: `ios-desktop-folder-sync.spec.ts`, `ios-desktop-note-sync.spec.ts`, `ios-desktop-task-sync.spec.ts`, `ios-desktop-project-sync.spec.ts`
- **New files only where none exist**: `smart-folder-sync.spec.ts` (cross-instance), `ios-desktop-smart-folder-sync.spec.ts` (iOS), `project-sync.spec.ts` (cross-instance desktop), `sync-conflicts.spec.ts` (concurrent conflicts)

### Existing Test Overlap
`folder-sync.spec.ts` already has cross-instance tests for: name, rename, reparent, delete, nested hierarchy, concurrent convergence, CRDT files. Phase 2 should only ADD missing tests: restart persistence, order field, cross-instance restart, UI live updates.

Similarly, `ios-desktop-*-sync.spec.ts` files have partial coverage. Phases should only add missing tests to those files.

### Existing Helper Coverage
`cross-machine-sync-helpers.ts` already has: `getFirstSdId`, `createNote`, `listNotes`, `deleteNote`, `createFolder`, `listFolders`, `createProject`, `createTask`, `listTasks`, `getTask`, `addBlocker`, `getBlockers`, `addDiscoveredFrom`, `getDiscoveredFrom`, `updateTask`, `getParentTask`.

Phase 1 needs to add only MISSING helpers, not duplicate existing ones.

### TDD Note
Since these are pure test files (tests ARE the deliverable), TDD means:
1. Write Phase 1 infrastructure helpers
2. Verify helpers work via simple smoke tests or unit tests in `utils/__tests__/`
3. Then use helpers in E2E tests

### Ordering Verification
- Phase 1 (infrastructure) must complete before Phases 2-7 ✓
- Phases 2-6 are independent of each other (different entity types) — could theoretically parallelize
- Phase 7 (conflicts) depends on at least some entity types being testable ✓
- Feedback loop: Phase 2 (folders) tests the most suspected bug (disappearing folders) — good to have early ✓

## Phases

- [Phase 1: Test Infrastructure](./PLAN-PHASE-1.md)
- [Phase 2: Folder Sync Tests](./PLAN-PHASE-2.md)
- [Phase 3: Note Sync Tests](./PLAN-PHASE-3.md)
- [Phase 4: Smart Folder Sync Tests](./PLAN-PHASE-4.md)
- [Phase 5: Task Sync Tests](./PLAN-PHASE-5.md)
- [Phase 6: Project Sync Tests](./PLAN-PHASE-6.md)
- [Phase 7: Concurrent Conflict Tests](./PLAN-PHASE-7.md)

## Tasks

- [x] 🟩 **Phase 1: Test Infrastructure**
  - [x] 🟩 Add smart folder iOS simulator utilities (`ios-simulator.ts`)
  - [x] 🟩 Add missing IPC helpers to `cross-machine-sync-helpers.ts` (folder rename/move/delete/reorder, note move/restore/pin, smart folder CRUD, project update/states/types, task field updates)
  - [x] 🟩 Add UI verification helpers (`utils/ui-verification-helpers.ts`)
  - [x] 🟩 Add app restart helper
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Phase 2: Folder Sync Tests** (extend `folder-sync.spec.ts` + `ios-desktop-folder-sync.spec.ts`)
  - [x] 🟩 Restart persistence (5 tests: create, nested, notes, rename, delete)
  - [x] 🟩 Cross-instance order field sync (1 test: reorder)
  - [x] 🟩 Cross-instance restart (3 tests: create, rename, delete → restart B)
  - [x] 🟩 iOS↔Desktop: reparent on iOS, desktop delete → CRDT check
  - [x] 🟩 UI live update verification (3 tests: create, rename, delete WITHOUT reload)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Phase 3: Note Sync Tests** (extend `note-sync.spec.ts` + `ios-desktop-note-sync.spec.ts`)
  - [x] 🟩 Restart persistence (create → restart → verify)
  - [x] 🟩 Cross-instance per-field: folderId, pinned, deleted, restore, permanent delete (NEW)
  - [x] 🟩 iOS↔Desktop: add missing tests (delete, move→CRDT, delete→CRDT)
  - [x] 🟩 UI live update verification (note list reflects changes WITHOUT reload)
  - [x] 🟩 Update PLAN.md

- [ ] 🟥 **Phase 4: Smart Folder Sync Tests** (NEW `smart-folder-sync.spec.ts` + NEW `ios-desktop-smart-folder-sync.spec.ts`)
  - [ ] 🟥 Cross-instance CRUD per field (name, icon, filter, sort, deleted)
  - [ ] 🟥 Restart persistence
  - [ ] 🟥 iOS↔Desktop smart folder sync (create, update, delete)
  - [ ] 🟥 UI live update verification (sidebar reflects smart folder changes)
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Phase 5: Task Sync Tests** (extend `task-sync.spec.ts` + `ios-desktop-task-sync.spec.ts`)
  - [ ] 🟥 Enable skipped cross-instance tests + add per-field: title, stateId, priority, typeId, color, folderId, parentTaskId, pinned, deleted, listPosition, boardPositions
  - [ ] 🟥 Cross-instance relationship sync: blockers (add/remove), discoveredFrom (add/remove)
  - [ ] 🟥 Restoration from Recently Deleted across instances
  - [ ] 🟥 Permanent deletion across instances
  - [ ] 🟥 iOS↔Desktop: add missing field tests
  - [ ] 🟥 Restart persistence
  - [ ] 🟥 UI live update verification (task list/kanban reflects changes)
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Phase 6: Project Sync Tests** (NEW `project-sync.spec.ts` + extend `ios-desktop-project-sync.spec.ts`)
  - [ ] 🟥 Cross-instance CRUD per field: name, description, defaultFolderId, deleted, purged
  - [ ] 🟥 Cross-instance state sync: add, update (name, color, isTerminal), remove, reorder
  - [ ] 🟥 Cross-instance type sync: add, update (name, icon), remove, reorder
  - [ ] 🟥 Deletion and restoration across instances
  - [ ] 🟥 iOS↔Desktop: add missing state/type sync tests
  - [ ] 🟥 Restart persistence
  - [ ] 🟥 UI live update verification (project selector reflects changes)
  - [ ] 🟥 Update PLAN.md

- [ ] 🟥 **Phase 7: Concurrent Conflict Tests** (NEW `sync-conflicts.spec.ts`)
  - [ ] 🟥 Folder: simultaneous rename, rename vs delete
  - [ ] 🟥 Note: simultaneous edits, move vs delete
  - [ ] 🟥 Task: simultaneous field updates, field vs delete
  - [ ] 🟥 Smart folder: simultaneous updates, update vs delete
  - [ ] 🟥 Project: simultaneous state changes
  - [ ] 🟥 All use FileSyncSimulator (follow `cross-machine-sync-move-conflict.spec.ts` pattern)
  - [ ] 🟥 Update PLAN.md

## Deferred Items

(None — all items approved by user)

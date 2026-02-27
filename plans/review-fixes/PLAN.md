# Review Fixes — Implementation Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)
**Verification:** [VERIFICATION.md](./VERIFICATION.md)
**Deferred Items:** [DEFERRED-ITEMS.md](./DEFERRED-ITEMS.md)

## Design Compliance

| Document                                  | Status                                                                                                                 |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `ADR/storage/format-design.md`            | Phase 2 preserves binary log format, offset semantics, varint encoding. BUG-1 fix aligns folder manager with the spec. |
| `ADR/storage/yjs-sync-architecture.md`    | Phase 2 preserves vector clock semantics, origin markers. Shared engine doesn't change sync behavior.                  |
| `ADR/storage/activity-log-consumption.md` | BUG-3 fix aligns `KNOWN_ITEM_TYPES` with actual item types used in activity logs.                                      |
| `ADR/architecture/data-flow.md`           | Phase 3 consolidates the "write CRDT then update SQL cache" pattern. No ADR violations introduced.                     |

## Phase 1 — Bug Fixes

**Progress:** `100%` | **Details:** [PLAN-PHASE-1.md](./PLAN-PHASE-1.md)

- [x] 🟩 BUG-1: Fix FolderStorageManager offset calculation
- [x] 🟩 BUG-2: Fix FolderStorageManager truncation error handling
- [x] 🟩 BUG-3: Add `'virtual-folder'` to `KNOWN_ITEM_TYPES`
- [x] 🟩 BUG-4: Fix `loadNoteFromCache` ref counting
- [x] 🟩 BUG-5: Create `safeBroadcast` utility + consolidate all direct broadcast sites
- [x] 🟩 BUG-6: Fix misleading test name
- [x] 🟩 MED-13: Remove debug logging from NoteStorageManager

## Phase 2 — Storage Manager Consolidation

**Progress:** `100%` | **Details:** [PLAN-PHASE-2.md](./PLAN-PHASE-2.md)

- [x] 🟩 Extract shared interfaces to `storage-types.ts`
- [x] 🟩 Extract shared utility functions to `crdt-storage-engine.ts`
- [x] 🟩 Write tests for shared engine functions (12 tests)
- [x] 🟩 Refactor note-storage-manager to use shared engine
- [x] 🟩 Refactor task-storage-manager to use shared engine
- [x] 🟩 Refactor folder-storage-manager to use shared engine (fixes BUG-1/BUG-2 permanently)
- [x] 🟩 Refactor project-storage to use shared engine
- [x] 🟩 Refactor projects-storage to use shared engine
- [x] 🟩 Refactor smart-folder-storage to use shared engine
- [x] 🟩 Add write queues to singleton managers (folder, projects, smart-folder)

## Phase 3 — Tag/Link Extraction Consolidation

**Progress:** `100%` | **Details:** [PLAN-PHASE-3.md](./PLAN-PHASE-3.md)

- [x] 🟩 Extract `syncNoteIndexes` utility function
- [x] 🟩 Write tests for `syncNoteIndexes` (11 tests)
- [x] 🟩 Refactor note-handlers.ts to use `syncNoteIndexes`
- [x] 🟩 Refactor note-edit-handlers.ts to use `syncNoteIndexes`
- [x] 🟩 Refactor sd-watcher-callbacks.ts (both new + update paths) to use `syncNoteIndexes`
- [x] 🟩 Fix missing tag extraction in sd-watcher-callbacks sites
- [x] 🟩 Refactor sd-watcher-helpers.ts to use `syncNoteIndexes`

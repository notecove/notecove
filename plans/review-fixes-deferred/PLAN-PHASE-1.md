# Phase 1 — Safety Fixes & Quality Quick Wins

**Progress:** `100%`

## Phase 1a — Safety Fixes (commit checkpoint)

### 1. MED-12: CORS Localhost Restriction

- [x] 🟩 Write test: verify CORS rejects non-localhost origin
- [x] 🟩 Change `origin: true` → callback-based validation checking hostname is localhost/127.0.0.1
- [x] 🟩 Verify test passes (33 tests)
- [x] 🟩 No test mocks needed for CORS config

### 2. LOW-4: Path Traversal Validation

- [x] 🟩 Write test: `validateItemId` rejects `../`, `/`, `\`, null bytes
- [x] 🟩 Added `validateItemId()` in `packages/shared/src/utils/sharding.ts` at path construction sites
- [x] 🟩 Test passes (35 sharding tests)

### 3. LOW-2: Vector Clock JSON.parse Error Handling

- [x] 🟩 Write test: malformed vector clock JSON → returns empty `{}` with log warning
- [x] 🟩 Add try-catch in `packages/shared/src/storage/crdt-storage-engine.ts`
- [x] 🟩 Test passes (13 tests)

### 4. LOW-1: hasDeletedAncestor Performance

- [x] 🟩 Refactored to accept optional `Map<UUID, FolderData>` parameter (O(1) vs O(n) lookups)
- [x] 🟩 `getVisibleFolders` builds Map once, passes to all `hasDeletedAncestor` calls
- [x] 🟩 All 44 folder tree tests pass

### 5. LOW-3: Crash Recovery Offset

- [x] 🟩 Evaluated against ADR — offset=0 is acceptable because `applyLogRecords` skips by sequence
- [x] 🟩 Added detailed explanatory comment in `crash-recovery.ts`

## Phase 1b — Quality Quick Wins (commit checkpoint)

### 5.5. MED-5: Shared tsconfig.base.json (moved up from Phase 6)

- [x] 🟩 Created `tsconfig.base.json` at repo root with conservative common strict settings
- [x] 🟩 Updated `packages/desktop/tsconfig.json` and `packages/shared/tsconfig.json` to extend base
- [x] 🟩 Fixed 1 type error: `AppError.cause` needed `override` keyword
- [x] 🟩 Typecheck passes across all packages

### 6. LOW-14: Re-export attachment.ts

- [x] 🟩 Added `export * from './attachment.js';` to `packages/shared/src/types/index.ts`
- [x] 🟩 Typecheck passes

### 7. MED-14: Deduplicate generateBase32Id

- [x] 🟩 Found duplicate in `packages/desktop/src/renderer/src/utils/id-generation.ts`
- [x] 🟩 Updated 4 renderer files to import from `@shared/utils/id-generation`
- [x] 🟩 Deleted duplicate file

### 8. MED-8: Stale Closure in SD Deletion Handler

- [x] 🟩 Moved ref declarations before the SD deletion handler
- [x] 🟩 Changed handler to use refs (`selectedNoteIdRef`, `minimalModeRef`, `activeSdIdRef`)
- [x] 🟩 Kept deps `[selectedNoteId, activeSdId, minimalMode]` for proper cleanup/re-registration
- [x] 🟩 Refs protect against stale closures in async operations within the handler
- [x] 🟩 All 25 App tests pass

### 9. MED-9: fetchNoteMetadata Cancellation

- [x] 🟩 Added `isStale` flag pattern with cleanup function in useEffect
- [x] 🟩 Typecheck passes

### 10. LOW-5: Batch DB Lookups for Note Discovery

- [x] 🟩 Added `getNotes(noteIds)` batch method to NoteRepository + Database interface
- [x] 🟩 Added `getTasks(taskIds)` batch method to TaskRepository
- [x] 🟩 Added `taskIdsExist(taskIds)` lightweight existence check to TaskRepository
- [x] 🟩 Refactored `getBlockingTasks`, `getBlockedByTasks`, `getDiscoveredFromTasks` to single JOIN queries
- [x] 🟩 Refactored `syncRelationshipsFromCRDT` to use batch existence check
- [x] 🟩 Updated callers: task-handlers, note-edit-handlers, sd-watcher-callbacks, sd-watcher-helpers, export-import-handlers
- [x] 🟩 Updated all mock implementations (test-utils, crdt-manager, diagnostics, backup, image-handlers)
- [x] 🟩 All 3807 desktop tests + 2835 shared tests pass

### 11. Update Plan

- [x] 🟩 Updated PLAN.md and this file with progress

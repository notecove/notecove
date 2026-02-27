# Phase 2 — Storage Manager Consolidation

**Progress:** `100%`

## Context

Six storage managers share near-identical implementations of `applyLogRecords`, `getLogWriter`, `initializeSequenceFromVectorClock`, `saveUpdate`, `loadFromDisk`, `loadFromCache`, and `finalize`. This phase extracts shared interfaces and utility functions, then refactors all 6 managers to delegate to them.

**Approach:** Utility functions (not base class). Managers keep their own public APIs and compose the shared functions.

**Key variations parameterized:**

- Sequence key: composite `"${sdId}:${itemId}"` (note, task, project) vs simple `sdId` (folder, projects, smart-folder)
- Write queue: now present on ALL managers (previously only note, task, project)
- Log dir field name: `logs` (5 managers) vs `updates` (project-storage)
- Result wrapping: raw `Y.Doc` (5 managers) vs `ProjectDoc` wrapper (project-storage)
- Log tag: `[NoteStorageManager]`, `[TaskStorageManager]`, etc.

## Step 1: Extract shared interfaces

- [x] 🟩 Created `packages/shared/src/storage/storage-types.ts`
- [x] 🟩 Moved `VectorClock`, `SaveUpdateResult`, `LogCompressionOptions` to shared file
- [x] 🟩 Defined `CRDTLogPaths` interface
- [x] 🟩 Updated all 6 managers to import from `storage-types.ts`
- [x] 🟩 Removed duplicate interface definitions from each manager
- [x] 🟩 Fixed smart-folder-storage import (was importing from note-storage-manager)
- [x] 🟩 All managers re-export shared types for backward compatibility
- [x] 🟩 Updated `index.ts` to also export from `storage-types.ts`
- [x] 🟩 Fixed `VectorClock` name collision with `utils/vector-clock.ts` — exported as `StorageVectorClock` from storage index
- [x] 🟩 Typecheck passes

## Step 2: Extract shared utility functions

- [x] 🟩 Created `packages/shared/src/storage/crdt-storage-engine.ts`
- [x] 🟩 Extracted `applyLogRecords(params)` — uses maxSequence tracking, rethrows truncation
- [x] 🟩 Extracted `createLogWriter(params)` — with compression rotation callback
- [x] 🟩 Extracted `initializeSequence(instanceId, seqKey, vectorClock, sequences)`
- [x] 🟩 Extracted `saveUpdateQueued(params)` — with write queue serialization
- [x] 🟩 Extracted `saveUpdateDirect(params)` — without queue
- [x] 🟩 Extracted `loadFromDisk(params)` — snapshot + logs full load
- [x] 🟩 Extracted `loadFromCache(params)` — cached state + new logs
- [x] 🟩 Extracted `finalizeWriters(logWriters)` — finalize and clear
- [x] 🟩 Wrote comprehensive tests in `__tests__/crdt-storage-engine.test.ts`

**Note:** Used `| undefined` instead of `?` for compressionOptions in engine params to satisfy `exactOptionalPropertyTypes`.

## Step 3: Refactor managers one at a time

All 6 managers refactored — each delegates to shared engine functions while keeping its own public API, DB interface, and type-specific concerns.

### 3a: note-storage-manager.ts

- [x] 🟩 Refactored to use `loadFromDisk`, `loadFromCache`, `createLogWriter`, `initializeSequence`, `saveUpdateQueued`, `finalizeWriters`
- [x] 🟩 All note-storage-manager tests pass

### 3b: task-storage-manager.ts

- [x] 🟩 Same refactor — structurally identical to note manager
- [x] 🟩 All task-storage-manager tests pass

### 3c: folder-storage-manager.ts

- [x] 🟩 Refactored — BUG-1/BUG-2 now permanently fixed (shared engine uses `maxSequence` + `record.bytesRead`)
- [x] 🟩 All folder-storage-manager tests pass

### 3d: project-storage.ts

- [x] 🟩 Refactored — `paths.updates` passed to engine's `logsDir` parameter
- [x] 🟩 `ProjectDoc` wrapping kept as manager's own concern after `loadFromDisk`/`loadFromCache`
- [x] 🟩 All project-storage tests pass (via full test suite)

### 3e: projects-storage.ts

- [x] 🟩 Refactored — singleton, uses `saveUpdateQueued`
- [x] 🟩 All tests pass

### 3f: smart-folder-storage.ts

- [x] 🟩 Refactored — singleton, uses `saveUpdateQueued`
- [x] 🟩 Imports from `storage-types.ts` (no longer from note-storage-manager)
- [x] 🟩 All tests pass

## Step 4: Add write queues to singleton managers

- [x] 🟩 Added write queue to folder-storage-manager — changed from `saveUpdateDirect` to `saveUpdateQueued`
- [x] 🟩 Added write queue to projects-storage — changed from `saveUpdateDirect` to `saveUpdateQueued`
- [x] 🟩 Added write queue to smart-folder-storage — changed from `saveUpdateDirect` to `saveUpdateQueued`
- [x] 🟩 Wrote tests verifying concurrent writes are serialized (5 concurrent writes, monotonic sequences)
- [x] 🟩 Wrote test verifying parallel writes to different queue keys are independent
- [x] 🟩 All 113 storage manager tests pass (57 engine/singleton + 56 per-document managers)
- [x] 🟩 Updated plan docs

## Deviations from Plan

- Step 3c/3e/3f initially used `saveUpdateDirect` (no queue) — corrected in Step 4 to use `saveUpdateQueued`
- `VectorClock` type name collision discovered between `storage-types.ts` and `utils/vector-clock.ts` — resolved by aliasing as `StorageVectorClock` in storage index exports

## Outcome

- ~1500 lines of duplicated code eliminated
- Single source of truth for log reading, writing, offset tracking, truncation handling
- BUG-1 and BUG-2 structurally prevented (folder manager uses same code as everyone else)
- All 6 managers now use write queues for consistency
- All existing tests pass unchanged (public APIs don't change)

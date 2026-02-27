# Phase 2 — Storage Manager Consolidation

**Progress:** `0%`

## Context

Six storage managers share near-identical implementations of `applyLogRecords`, `getLogWriter`, `initializeSequenceFromVectorClock`, `saveUpdate`, `loadFromDisk`, `loadFromCache`, and `finalize`. This phase extracts shared interfaces and utility functions, then refactors all 6 managers to delegate to them.

**Approach:** Utility functions (not base class). Managers keep their own public APIs and compose the shared functions.

**Key variations to parameterize:**

- Sequence key: composite `"${sdId}:${itemId}"` (note, task, project) vs simple `sdId` (folder, projects, smart-folder)
- Write queue: present (note, task, project) vs absent (folder, projects, smart-folder)
- Log dir field name: `logs` (5 managers) vs `updates` (project-storage)
- Result wrapping: raw `Y.Doc` (5 managers) vs `ProjectDoc` wrapper (project-storage)
- Log tag: `[NoteStorageManager]`, `[TaskStorageManager]`, etc.

## Step 1: Extract shared interfaces

- [ ] 🟥 Create `packages/shared/src/storage/storage-types.ts`
- [ ] 🟥 Move `VectorClock`, `SaveUpdateResult`, `LogCompressionOptions` from note-storage-manager
- [ ] 🟥 Define `CRDTLogPaths` interface (with `logsDir` and `snapshotsDir` fields)
- [ ] 🟥 Define `LoadResult` interface (doc, vectorClock, sequences)
- [ ] 🟥 Update all 6 managers to import from `storage-types.ts`
- [ ] 🟥 Remove duplicate interface definitions from each manager
- [ ] 🟥 Fix smart-folder-storage import (currently imports from note-storage-manager)
- [ ] 🟥 Run typecheck to verify no breakage
- [ ] 🟥 Grep for and update all test files that import these interfaces
- [ ] 🟥 Update plan docs

## Step 2: Extract shared utility functions

- [ ] 🟥 Create `packages/shared/src/storage/crdt-storage-engine.ts`
- [ ] 🟥 Extract `applyLogRecords(params)` — parameterized by log tag, logsDir, doc, vectorClock, sequences, seqKey, fs
- [ ] 🟥 Extract `createLogWriter(params)` — parameterized by log tag, logsDir, snapshotsDir, doc, compression options, fs
- [ ] 🟥 Extract `initializeSequence(seqKey, vectorClock, sequences)` — handles both key shapes
- [ ] 🟥 Extract `saveUpdateToLog(params)` — parameterized by writer, data, sequence, seqKey; two variants (queued vs direct)
- [ ] 🟥 Extract `loadSnapshotIntoDoc(snapshotPath, doc, fs)` — shared snapshot loading
- [ ] 🟥 Extract `loadFromCacheCommon(cachedState, cachedVectorClock, doc)` — apply cached state
- [ ] 🟥 Extract `finalizeWriter(writer)` — close and cleanup
- [ ] 🟥 Write comprehensive tests for each extracted function in `__tests__/crdt-storage-engine.test.ts`
- [ ] 🟥 Update plan docs

## Step 3: Refactor managers one at a time

For EACH manager, the process is:

1. Replace the method body with a call to the shared function
2. Run that manager's existing tests — they must pass unchanged
3. Remove now-dead code

### 3a: note-storage-manager.ts

- [ ] 🟥 Replace `applyLogRecords` body with call to shared `applyLogRecords`
- [ ] 🟥 Replace `getLogWriter` body with call to shared `createLogWriter`
- [ ] 🟥 Replace `initializeSequenceFromVectorClock` with shared `initializeSequence`
- [ ] 🟥 Replace `saveUpdate` with shared `saveUpdateToLog` (queued variant)
- [ ] 🟥 Replace `loadNote`/`loadNoteFromCache` internals with shared functions
- [ ] 🟥 Replace `finalize` with shared `finalizeWriter`
- [ ] 🟥 Run note-storage-manager tests
- [ ] 🟥 Update plan docs

### 3b: task-storage-manager.ts

- [ ] 🟥 Same refactor as 3a (structurally identical to note manager)
- [ ] 🟥 Run task-storage-manager tests
- [ ] 🟥 Update plan docs

### 3c: folder-storage-manager.ts

- [ ] 🟥 Same refactor — this permanently fixes BUG-1 and BUG-2 since shared code uses `record.bytesRead` and rethrows truncation
- [ ] 🟥 Run folder-storage-manager tests
- [ ] 🟥 Update plan docs

### 3d: project-storage.ts

- [ ] 🟥 Same refactor — note `paths.updates` → `paths.logsDir` normalization
- [ ] 🟥 Handle `ProjectDoc` wrapping (manager keeps this as its own concern)
- [ ] 🟥 Run project-storage tests
- [ ] 🟥 Update plan docs

### 3e: projects-storage.ts

- [ ] 🟥 Same refactor (singleton, no write queue)
- [ ] 🟥 Run projects-storage tests
- [ ] 🟥 Update plan docs

### 3f: smart-folder-storage.ts

- [ ] 🟥 Same refactor (singleton, no write queue)
- [ ] 🟥 Remove import of interfaces from note-storage-manager (now from storage-types)
- [ ] 🟥 Run smart-folder-storage tests
- [ ] 🟥 Update plan docs

## Step 4: Add write queues to singleton managers

- [ ] 🟥 Add write queue to folder-storage-manager (MED-1)
- [ ] 🟥 Add write queue to projects-storage (MED-1)
- [ ] 🟥 Add write queue to smart-folder-storage (MED-1)
- [ ] 🟥 Write tests verifying concurrent writes are serialized
- [ ] 🟥 Run full test suite for storage managers
- [ ] 🟥 Update plan docs

## Expected Outcome

- ~1500 lines of duplicated code eliminated
- Single source of truth for log reading, writing, offset tracking, truncation handling
- BUG-1 and BUG-2 structurally prevented (folder manager uses same code as everyone else)
- All managers get write queues for consistency
- All existing tests pass unchanged (public APIs don't change)

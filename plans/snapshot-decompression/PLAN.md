# Snapshot Decompression Fix

**Overall Progress:** `85%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

## Context

Compressed `.snapshot.zst` files are silently skipped because `SnapshotReader.isComplete()` and `findBestSnapshot()` don't accept a decompress option, and `loadFromDisk()` doesn't pass one.

## Tasks

### Phase 1: SnapshotReader fix (TDD)

- [x] 🟩 **Step 1: RED — Write failing snapshot-reader tests**
- [x] 🟩 **Step 2: GREEN — Fix SnapshotReader**

### Phase 2: loadFromDisk fix (TDD)

- [x] 🟩 **Step 3: RED — Write failing crdt-storage-engine test**
- [x] 🟩 **Step 4: GREEN — Fix loadFromDisk**

### Phase 3: CrashRecovery fix (TDD)

- [x] 🟩 **Step 5: RED — Write failing crash-recovery tests**
- [x] 🟩 **Step 6: GREEN — Fix CrashRecovery**

### Phase 4: Verify

- [ ] 🟨 **Step 7: Run CI and verify**
  - [x] 🟩 All storage tests pass
  - [x] 🟩 Shared typecheck passes
  - [ ] 🟥 Full CI (format, lint, typecheck, test, iOS build)
  - [ ] 🟥 Manual verification by user

## Deferred Items

None.

# Feature Implementation Plan: No Default Folders

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

## Summary

Remove the automatic creation of demo folders (Work, Personal, Recipes, etc.) when a new Storage Directory is created. Currently only affects Desktop - iOS already doesn't create default folders.

## Tasks

- [x] 🟩 **Step 1: Write failing test**
  - [x] 🟩 Update `crdt-manager.test.ts` test to expect empty folder tree for new SDs
  - [x] 🟩 Run test to confirm it fails (TDD red phase) - ✅ Failed as expected (got 5 folders, expected 0)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Remove demo folder creation from Desktop**
  - [x] 🟩 Remove the `createDemoFolders()` method from `crdt-manager.ts`
  - [x] 🟩 Remove both calls to `createDemoFolders()` in `loadFolderTreeUpdates()`
  - [x] 🟩 Update comment in `index.ts` (line 619) - no longer about demo folder creation
  - [x] 🟩 Run test to confirm it passes (TDD green phase) - ✅ All 51 tests pass
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Verify iOS behavior**
  - [x] 🟩 Confirm iOS `CRDTManager.swift` has no demo folder creation
  - [x] 🟩 Document confirmation in PLAN.md
  - [x] 🟩 Update PLAN.md

**iOS Confirmation:** The iOS `CRDTManager.swift` `loadFolderTreeState()` function (lines 1903-1954) only:

1. Creates an empty folder tree in JS bridge
2. Loads log files from disk
3. Returns the state
   There is NO demo folder creation logic. iOS already behaves as desired.

- [x] 🟩 **Step 4: Run targeted tests**
  - [x] 🟩 Run desktop CRDT manager tests - ✅ 51 tests pass
  - [x] 🟩 Run any folder-related tests to ensure nothing broke - ✅ 144 tests pass
  - [x] 🟩 Update PLAN.md

## Deferred Items

None.

## Files Modified

| File                                                            | Change                                                 |
| --------------------------------------------------------------- | ------------------------------------------------------ |
| `packages/desktop/src/main/crdt/crdt-manager.ts`                | ✅ Removed `createDemoFolders()` and its calls         |
| `packages/desktop/src/main/crdt/__tests__/crdt-manager.test.ts` | ✅ Updated test to expect empty folders                |
| `packages/desktop/src/main/index.ts`                            | ✅ Updated outdated comment about demo folder creation |

## Design Compliance

**Documents checked:**

- `ADR/storage/format-design.md` - No constraints on folder creation behavior
- `ADR/storage/yjs-sync-architecture.md` - No constraints on initial folder state

**Violations found:** None. Demo folder creation was a convenience feature, not architectural.

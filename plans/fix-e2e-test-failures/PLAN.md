# Fix E2E Test Failures Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

## Summary

The E2E tests (`deletion-sync.spec.ts`, `folder-sync.spec.ts`, `task-cross-instance-sync.spec.ts`) were failing due to **API signature bugs** introduced when the tests were originally written in commit `bf4c08f0`. The tests never actually passed - they were broken from day 1.

### Root Causes Identified

1. **`listNotes(window)`** was calling `note.list()` without required `sdId` parameter
2. **`folder.update()`** API doesn't exist - should use `folder.rename()` and `folder.move()`
3. **`folder.delete(folderId)`** was missing required `sdId` parameter
4. **Several tests** were using `sdId` variable without defining it first

### Results After Fixes

| Test Category        | Status            | Notes                                            |
| -------------------- | ----------------- | ------------------------------------------------ |
| Note deletion sync   | ✅ PASS           | API signature fixed                              |
| Folder creation sync | ✅ PASS           | Already worked                                   |
| Folder rename sync   | ✅ PASS           | Fixed updateFolder helper                        |
| Folder move sync     | ✅ PASS           | Fixed updateFolder helper                        |
| Folder deletion sync | ✅ PASS           | Fixed deleteFolder helper                        |
| Task deletion sync   | ❌ FAIL (correct) | Fails because projects don't sync (Phase 4-bis)  |
| Task creation sync   | ❌ FAIL (correct) | Fails because projects don't sync (Phase 4-bis)  |
| Filename collisions  | ✅ PASS           | Rewrote test to properly insert images via paste |

The task tests fail for the **correct reason** now - projects are stored in SQLite per-instance and don't sync via CRDT yet. This is documented in the Phase 4-bis plan and will be addressed there.

## Tasks

- [x] 🟩 **Step 1: Investigate test failures**
  - [x] 🟩 Found tests were on `separate-task-storage` branch, not `task-tracking-system`
  - [x] 🟩 Git bisect revealed tests never passed - broken from commit `bf4c08f0`

- [x] 🟩 **Step 2: Fix `listNotes` helper**
  - [x] 🟩 Updated `cross-machine-sync-helpers.ts` to require `sdId` parameter
  - [x] 🟩 Updated all call sites in `deletion-sync.spec.ts`
  - [x] 🟩 Fixed local `listNotes` in `task-cross-instance-sync.spec.ts`

- [x] 🟩 **Step 3: Fix `updateFolder` helper**
  - [x] 🟩 Replaced non-existent `folder.update()` with `folder.rename()` and `folder.move()`
  - [x] 🟩 Added required `sdId` parameter
  - [x] 🟩 Updated all call sites in `folder-sync.spec.ts`

- [x] 🟩 **Step 4: Fix `deleteFolder` helper**
  - [x] 🟩 Added required `sdId` parameter
  - [x] 🟩 Updated call site in `folder-sync.spec.ts`

- [x] 🟩 **Step 5: Add missing `sdId` definitions**
  - [x] 🟩 Added `const sdId = await getFirstSdId(window1)` to:
    - `deletion log entries created with vector clocks` test
    - `multiple concurrent deletions converge correctly` test

- [x] 🟩 **Step 6: Verify fixes**
  - [x] 🟩 Typecheck passes
  - [x] 🟩 9 tests pass (note/folder sync)
  - [x] 🟩 Task tests fail for correct reason (projects don't sync)

- [x] 🟩 **Step 7: Fix markdown-export-media filename collisions test**
  - [x] 🟩 Original test used `media.saveForNote()` which only saves files, doesn't insert into note content
  - [x] 🟩 Rewrote test to use clipboard + paste approach (same as `image-paste.spec.ts`)
  - [x] 🟩 Test now properly inserts images via TipTap's `handlePaste` handler

## Files Modified

1. `packages/desktop/e2e/cross-machine-sync-helpers.ts` - Fixed `listNotes` helper
2. `packages/desktop/e2e/deletion-sync.spec.ts` - Fixed `listNotes` calls, added missing `sdId` definitions
3. `packages/desktop/e2e/folder-sync.spec.ts` - Fixed `updateFolder` and `deleteFolder` helpers and call sites
4. `packages/desktop/e2e/task-cross-instance-sync.spec.ts` - Fixed local `listNotes` helper and call sites
5. `packages/desktop/e2e/markdown-export-media.spec.ts` - Rewrote filename collisions test to use clipboard paste

## Questions Answered

See [QUESTIONS-1.md](./QUESTIONS-1.md) and [QUESTIONS-2.md](./QUESTIONS-2.md) for full Q&A.

Key decisions:

- **Task tests**: Fix API signatures so they fail for the right reason (A)
- **markdown-export test**: Initially left as-is (C), later rewrote to properly insert images via clipboard paste
- **Git bisect**: Confirmed tests never passed - broken from day 1

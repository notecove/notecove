# Fix: SD Sync Not Detecting Changes from Other Profiles

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Root Cause Analysis:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

The `pollAndReload` function in `activity-sync.ts` incorrectly uses `profileId` from the activity log entry as the `instanceId` when calling `checkCRDTLogExists`. The actual `instanceId` is available from parsing the activity log filename but is passed as an unused parameter to `startSyncChain`.

## Tasks

- [x] 🟩 **Step 1: Write failing test**
  - [x] 🟩 Add test in `activity-sync.test.ts` that verifies `checkCRDTLogExists` is called with the correct `instanceId` (from filename, not from log entry)
  - [x] 🟩 Run test to confirm it fails

- [x] 🟩 **Step 2: Rename `instanceSeq` to `profileSeq`**
  - [x] 🟩 Rename the variable from `instanceSeq` to `profileSeq` throughout `activity-sync.ts`
  - [x] 🟩 Update comments to clarify it contains `profileId|sequence`, not instanceId

- [x] 🟩 **Step 3: Fix the `highestPendingSequence` tracking**
  - [x] 🟩 Modify the type of `highestPendingSequence` map value to include `sourceInstanceId` field
  - [x] 🟩 In `syncFromOtherInstances`, store `otherInstanceId` (from filename) when setting `highestPendingSequence`

- [x] 🟩 **Step 4: Update `startSyncChain` to use the stored instanceId**
  - [x] 🟩 Remove the unused `_otherInstanceId` parameter from `startSyncChain` (it's now in the map)
  - [x] 🟩 In `syncOneAndContinue`, get `sourceInstanceId` from `target` (the map value)

- [x] 🟩 **Step 5: Update `pollAndReload` to accept instanceId**
  - [x] 🟩 Add `sourceInstanceId` parameter to `pollAndReload`
  - [x] 🟩 Use the passed `sourceInstanceId` instead of parsing it from `profileSeq`

- [x] 🟩 **Step 6: Verify test passes**
  - [x] 🟩 Run the new test to confirm it passes (21 tests pass)
  - [x] 🟩 Run all activity-sync tests to ensure no regressions

- [x] 🟩 **Step 7: Run targeted e2e tests**
  - [x] 🟩 User manually tested with two profiles on shared SD - works!

- [x] 🟩 **Step 8: Run full CI**
  - [x] 🟩 format:check - Fixed
  - [x] 🟩 lint - 0 errors (45 warnings pre-existing)
  - [x] 🟩 typecheck - Pass
  - [x] 🟩 test - 139 suites, 2502 tests passed

## Deferred Items

None

## Files Modified

1. `packages/shared/src/storage/activity-sync.ts` - Main fix + rename
2. `packages/shared/src/storage/__tests__/activity-sync.test.ts` - Added 2 new tests

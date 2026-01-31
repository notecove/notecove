# Fix iOS Storage Access Flash - Implementation Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions & Analysis:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Problem Summary

When switching back to NoteCove from another app on iOS, users briefly see the "Storage access required" screen before the main app view appears. This is caused by a race condition in the app lifecycle:

1. App backgrounds → `releaseAccess()` sets `hasAccess = false` immediately
2. ContentView re-renders, showing error screen
3. App foregrounds → `resumeAccess()` runs
4. `hasAccess` becomes `true` again
5. Main view appears (but error screen was visible briefly)

## Solution

Don't update `hasAccess` when backgrounding. Only update it based on the actual result of `resumeAccess()` when foregrounding. This way:

- If resume succeeds → `hasAccess` stays `true`, no UI flash
- If resume fails → `hasAccess` becomes `false`, error screen shown (legitimate error)

## Tasks

- [x] 🟩 **Step 1: Modify StorageDirectoryManager.swift**
  - [x] 🟩 Remove `hasAccess = false` from `releaseAccess()` method (line 501)
  - [x] 🟩 Add NSLog to track when resources are released (for debugging)
  - [x] 🟩 Verify `resumeAccess()` correctly sets `hasAccess` based on success/failure
  - [x] 🟩 Update PLAN.md with progress

- [x] 🟩 **Step 2: Manual Testing**
  - [x] 🟩 Build and run app on iOS device/simulator
  - [x] 🟩 Complete onboarding and select a storage folder
  - [x] 🟩 Background the app (switch to another app)
  - [x] 🟩 Foreground the app (switch back to NoteCove)
  - [x] 🟩 Verify no "Storage access required" flash appears - ✅ **PASSED**
  - [x] 🟩 Test multiple background/foreground cycles - ✅ **PASSED**
  - [x] 🟩 Update PLAN.md with test results

- [x] 🟩 **Step 3: Run CI and Commit**
  - [x] 🟩 Run format check: `pnpm format:check` - ✅ **PASSED**
  - [x] 🟩 Run linter: `pnpm lint` - ✅ **PASSED**
  - [x] 🟩 Run typecheck: `pnpm typecheck` - ✅ **PASSED**
  - [x] 🟩 Run tests: `pnpm test` - ✅ **PASSED**
  - [x] 🟩 Fix any issues found - Fixed formatting in plan files
  - [ ] 🟨 Commit with message: "fix(ios): prevent storage access screen flash on app resume"
  - [ ] 🟨 Update PLAN.md with final status

## Files Modified

- `packages/ios/NoteCove/Storage/StorageDirectoryManager.swift` - Remove hasAccess update in releaseAccess()

## Design Compliance

No ADRs are applicable to this bug fix. This is an iOS-specific UI/lifecycle issue that doesn't affect:

- Storage format or CRDT operations
- Cross-SD operations
- IPC protocol
- Sync coordination

## Plan Critique (Phase 3)

### Ordering Analysis

✅ **Correct ordering**: Code change → Manual testing → CI checks → Commit

The ordering allows us to verify the fix immediately through manual testing before running expensive CI checks.

### Feedback Loop

✅ **Fast feedback**: We get to manual testing right after the code change (Step 2), which is appropriate for a visual UI bug.

### Debug Tools

✅ **Adequate logging**: The code already has NSLog statements in releaseAccess() and resumeAccess(). Adding one more log when releasing resources will help diagnose similar issues in the future.

### Dependencies Analysis

Verified all code paths that reference `hasAccess`:

- `StorageDirectoryManager.swift` - Sets the property (restoreAccess, releaseAccess, resumeAccess)
- `ContentView.swift` - Reads it to determine which view to show
- `OnboardingView.swift` - Uses local variable, not the @Published property

**Key insight**: While the app is backgrounded, the UI isn't visible, so it doesn't matter what `hasAccess` is set to. What matters is that when foregrounding:

1. `resumeAccess()` runs
2. It sets `hasAccess = resumedAny` based on actual success/failure
3. **Before** the UI becomes visible

This means our fix is safe - there are no code paths that depend on `hasAccess` being false while backgrounded.

### Edge Cases Covered

✅ **Access revoked while backgrounded**: If the user revokes permissions in iOS Settings while the app is backgrounded, `resumeAccess()` will fail (all `startAccessingSecurityScopedResource()` calls will fail), setting `hasAccess = false` and showing the appropriate error screen. This is correct behavior.

✅ **Multiple background/foreground cycles**: Plan includes testing this explicitly.

### Risk Assessment

**Low risk change**:

- One line removal
- Well-understood behavior
- No new state variables
- Failure mode is well-defined (resumeAccess() sets hasAccess = false if resume fails)

**Testing approach is appropriate**:

- Manual testing is best for visual bugs
- Lifecycle mocking would be complex and brittle
- The change is simple enough to verify through code inspection

### Missing Items

None identified. The plan is complete and minimal.

## Deferred Items

None.
